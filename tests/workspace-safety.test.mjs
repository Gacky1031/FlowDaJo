import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { rWorker } from "./r-worker.mjs";
import { tsModuleUrl } from "./ts-module.mjs";
const tools = await import(tsModuleUrl("src/worksheet-tools.ts"));

test("placement respects A4 margins and distinguishes partial from missing cards", () => {
  const page = { orientation:"landscape",left:0,top:0 };
  const ws = { printPages:[page], plots:[{left:24,top:24,width:344,height:314}],
    widgets:[{left:24, top:354, width:640,height:340}] };
  const comp = {left:744,top:24,width:440,height:360};
  assert.equal(tools.pageCoverage(comp,page),"partial");
  tools.placeWidget(ws,comp);
  assert.equal(tools.pageCoverage(comp,page),"inside");
  assert.equal(tools.pageCoverage({...comp,left:1400},page),"outside");
  assert.equal(tools.printChecks(ws,true,0).issues.length,0);
});

test("a local gate change invalidates only affected reviews", () => {
  const p={samples:[{id:"a",review:"done"},{id:"b",review:"done"}],gates:[]};
  const q=structuredClone(p);
  q.gates.push({id:"g",sampleId:"a",scope:"sample"});
  tools.updateReviews(p,q);
  assert.deepEqual(q.samples.map(s=>s.review),["recheck","done"]);
  const all=structuredClone(q);
  all.gates[0].scope="global";
  tools.updateReviews(q,all);
  assert.equal(all.samples[1].review,"recheck");
});

test("save versions are bounded, restorable, and conflicting saves do not overwrite", async () => {
  const dir=mkdtempSync(join(tmpdir(),"flowdajo-guard-"));
  const w=rWorker(dir);
  try {
    const path=join(dir,"test.json");
    const project={schema:"flowdesk-r/1",gates:[],samples:[]};
    let version;
    for (let i=0;i<7;i++) {
      const r=await w.call({action:"save",project:{...project,name:"p"+i},path,keepBackup:true,expectedVersion:version});
      version=r.fileVersion;
    }
    const {versions}=await w.call({action:"backup_history",path});
    assert.equal(versions.length,5);
    assert.equal((await w.call({action:"load",path:versions[0].path})).name,"p5");
    writeFileSync(path,"changed elsewhere");
    await assert.rejects(w.call({action:"save",path,project,expectedVersion:version}));
    assert.equal(readFileSync(path,"utf8"),"changed elsewhere");
  } finally {w.close();}
});

test("incremental masks match cold results after a parent is edited and siblings are reused",async()=>{
  const w=rWorker(mkdtempSync(join(tmpdir(),"flowdajo-masks-")));
  try {
    const sample=(await w.call({action:"demo"})).samples[0];
    const gate={id:"g",name:"g",type:"range",sampleId:sample.id,scope:"global",parent:"root",
      x:{channel:"FSC-A",scale:"linear"},bounds:[0,110000]};
    const gates=[{...gate,id:"c",name:"c",parent:"g"},gate,{...gate,id:"s",name:"s"}];
    const project={schema:"flowdesk-r/1",samples:[sample],gates};
    const run=()=>w.call({action:"worksheet",project,sampleId:sample.id,plots:[]});
    const a=await run();
    gate.bounds=[0,50000];
    const b=await run();
    const health=await w.call({action:"health"});
    assert.equal(health.cache.reusedGates,1);
    assert.ok(a.stats[sample.id][1].count>b.stats[sample.id][1].count);
    const cold=await w.call({action:"analyze",project,sampleId:sample.id});
    assert.deepEqual(b.stats[sample.id],cold.stats);
  } finally {w.close();}
});

test("worksheet PDF ignores draft matrices and skips report groups without cards",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"flowdajo-matrix-"));
  const w=rWorker(dir);
  try {
    const sample=(await w.call({action:"demo"})).samples[0];
    const draft=structuredClone(sample.compensation);
    draft.enabled=true;draft.values[0][1]=0.7777;
    sample.compensationDraft=draft;
    const other={...sample,id:"b"};
    const project={schema:"flowdesk-r/1",samples:[other,sample],gates:[]};
    const widget={id:"w",type:"compensation",sampleId:sample.id,width:440,height:360,left:10,top:10,
      draftSampleId:sample.id,displayCompensation:draft};
    const path=join(dir,"report.pdf");
    const r=await w.call({action:"worksheet_report_pdf",project,sampleId:sample.id,plots:[],widgets:[widget],path});
    assert.equal(r.pages,1);
    if(process.platform==="win32") {
      const pdf=readFileSync(path).toString("latin1");
      const content=[...pdf.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)].map(m=>{
        try{return inflateSync(Buffer.from(m[1],"latin1")).toString("latin1");}catch{return "";}
      }).join("");
      assert.match(content,/NOT APPLIED/);
      assert.match(content,/13[.]00/);
      assert.doesNotMatch(content,/77[.]77/);
    }
  }finally{w.close();}
});
