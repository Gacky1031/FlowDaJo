import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rWorker } from "./r-worker.mjs";
import { tsModuleUrl } from "./ts-module.mjs";
const model = await import(tsModuleUrl("src/model.ts"));
const x = {channel:"FSC-A",scale:"linear"}, y = {channel:"SSC-A",scale:"linear"};
const range = (id,a,b,parent="root") => ({id,name:id,type:"range",sampleId:"s",scope:"global",parent,x,y,bounds:[a,b]});
const bool = (id,operator,refs,parent="root") => ({
  id,name:id,type:"boolean",sampleId:"s",scope:"global",parent,x,y,
  logic:{operator,terms:refs.map(t=>({id:t.replace(/^!/,""),not:t.startsWith("!")}))}
});
const demoGates = () => [
  bool("difference","and",["A","!B"]),bool("union","or",["A","B"]),
  bool("overlap","and",["A","B"]),bool("restricted","and",["!B"],"A"),
  bool("nested","and",["union","!overlap"]),range("child",0,500000,"nested"),
  range("A",0,110000),range("B",70000,180000),
];
test("Boolean gates calculate set membership within the parent and invalidate dependent caches",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"flowdajo-logic-"));
  const w=rWorker(dir);
  try {
    const sample=(await w.call({action:"demo"})).samples[0];
    sample.id="s";
    const project={schema:"flowdesk-r/1",samples:[sample,{...sample,id:"s2"}],gates:demoGates()};
    const plot={id:"p",x,y,sampleId:"s",population:["union"],mode:"scatter"};
    const run=()=>w.call({action:"worksheet",project,sampleId:"s",plots:[plot]});
    for (const threshold of [110000,85000]) {
      project.gates.find(g=>g.id==="A").bounds[1]=threshold;
      const result=await run();
      const counts=Object.fromEntries(result.stats.s.map(r=>[r.id,r.count]));
      assert.ok(counts.overlap>0 && counts.difference>0);
      assert.equal(counts.union,counts.A+counts.B-counts.overlap);
      assert.equal(counts.difference,counts.A-counts.overlap);
      assert.equal(counts.restricted,counts.difference);
      assert.equal(counts.nested,counts.union-counts.overlap);
      assert.equal(counts.child,counts.nested);
      assert.equal(result.plots.p.total,counts.union);
      assert.deepEqual(result.plots.p.displayGateIds,[]);
      const cold=await w.call({action:"analyze",project,sampleId:"s2"});
      assert.deepEqual(result.stats.s,cold.stats);
    }
    const csv=join(dir,"gates.csv");
    await w.call({action:"statistics_csv",project,path:csv, sampleIds:["s"]});
    assert.match(readFileSync(csv,"utf8"),/All events \/ A \/ restricted/);
    const path=join(dir,"test.json");
    await w.call({action:"save",project,path});
    const loaded=await w.call({action:"load",path});
    assert.deepEqual(loaded.gates[0].logic,project.gates[0].logic);
    const edited=project.gates[0];
    edited.logic.terms[0].id="difference";
    assert.match((await run()).errors["sample:s"],/cycle/);
    edited.logic.terms[0].id="unknown";
    assert.match((await run()).errors["sample:s"],/Missing/);
    edited.logic.terms[0].id="A";
    project.gates.find(g=>g.id==="A").scope="sample";
    assert.match((await run()).errors["sample:s"],/Global gates/);
  } finally {w.close();}
});

test("templates retain cross-branch operands, remap their IDs and reject invalid links",()=>{
  const gates=demoGates();
  const samples=[{id:"s",name:"S",channels:[x,y].map(a=>({id:a.channel,label:a.channel}))}];
  const project={schema:"flowdesk-r/1",samples,gates,worksheets:[]};
  const sheet={id:"w",name:"W",mode:"global",plots:[{id:"p",sampleId:"active",population:["nested"],x,y,mode:"scatter"}]};
  const template=model.createWorksheetTemplate(project,sheet,"s");
  assert.deepEqual(new Set(template.gateDefinitions.map(g=>g.id)),new Set(["A","B","union","overlap","nested","child"]));
  const mapped=model.applyWorksheetTemplate({...project,gates:[]},template,{s:"s"},{"FSC-A":"FSC-A","SSC-A":"SSC-A"},"s");
  assert.equal(model.booleanConflict(mapped.gates),undefined);
  const lookup=name=>mapped.gates.find(g=>g.name===name);
  assert.deepEqual(lookup("nested").logic.terms.map(t=>t.id),[lookup("union").id,lookup("overlap").id]);
  assert.equal(lookup("child").parent,lookup("nested").id);
  assert.ok(model.booleanConflict(mapped.gates.filter(g=>g.name!=="A")));
  lookup("union").logic.terms[0].id=lookup("child").id;
  assert.match(model.booleanConflict(mapped.gates),/循環/);
});
