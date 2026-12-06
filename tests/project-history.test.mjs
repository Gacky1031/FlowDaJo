import test from "node:test";
import assert from "node:assert/strict";
import { tsModuleUrl } from "./ts-module.mjs";
const { identifyProject, projectSources, sameExperiment, trackSource, newSourceFiles } = await import(tsModuleUrl("src/project-history.ts"));
const { reconcileDivaRevision } = await import(tsModuleUrl("src/diva-refresh.ts"));
const source = (path, md5, hashes) => ({ xml: [{ path, md5 }], hashes });
test("DIVA identity checks FCS content, copied folders, appended tubes and legacy XML records", () => {
  const original = source("C:/data/a.xml", "x", ["a","b"]);
  assert.ok(sameExperiment(original, source("E:/copy/a.xml","x",["a","b","c"])));
  assert.ok(sameExperiment(original, source("c:/DATA/a.xml","updated",["a","b","c"])));
  assert.ok(!sameExperiment(original, source("C:/data/a.xml","x",["other"])));
  assert.ok(!sameExperiment(original, source("E:/copy/a.xml","other",["a","different"])));
  const old = { divaMetadata: [{ file: "a.xml" }], samples: [{ md5: "a" },{ md5: "b" }] };
  assert.ok(sameExperiment(identifyProject(old), original));
  const project = { ...old, experimentSources: projectSources(old) };
  trackSource(project, source("D:/new/a.xml", "second", ["d"]));
  trackSource(project, source("C:/data/a.xml", "x", ["a","b","c"]));
  assert.equal(project.experimentSources.length, 2);
  assert.deepEqual(project.experimentSources[0].hashes, ["a","b","c"]);
});
test("samples-only deduplication retains extra identical tubes and matches relocated copies once", () => {
  const original = { path:"C:/data/tube.fcs", md5:"a" };
  const copy = { path:"E:/data/tube.fcs", md5:"a" };
  const other = { path:"E:/more/tube.fcs", md5:"a" };
  assert.deepEqual(newSourceFiles([copy, other], [original], true), [other]);
  assert.deepEqual(newSourceFiles([original, copy], [original], true), [copy]);
  assert.deepEqual(newSourceFiles([copy], [original], false), [copy]);
});
test("a revised DIVA XML preserves parent and plot references when gates are inserted", () => {
  const gate = (source, n, name, parent) => ({ id: "diva-" + source + "-t1-g" + n, name, parent, divaTemplate: "T", divaSourceId: source });
  const top = gate("old",1,"P1","root"), child = gate("old",2,"P2",top.id);
  const ws = source => ({ id:"diva-"+source+"-ws1", divaSourceId:source, divaTemplate:"T", plots:[{
    id:"diva-"+source+"-p1-1", x:{channel:"X"}, y:{channel:"Y"}, mode:"scatter", population:["P1"] }] });
  const file = "C:/data/experiment.xml";
  const project = { divaMetadata:[{sourcePath:file,stableId:"old",md5:"old"}], gates:[top,child], worksheets:[ws("old")] };
  const revision = () => {
    const parent = gate("new",2,"P1","root");
    return { divaMetadata:[{sourcePath:file,md5:"new"}], divaGates:[gate("new",1,"Extra","root"),parent,gate("new",3,"P2",parent.id)],
      divaWorksheets:[ws("new")], divaActiveWorksheet:"diva-new-ws1" };
  };
  const incoming = revision();
  reconcileDivaRevision(project,incoming);
  assert.equal(incoming.divaGates[1].id,top.id);
  assert.equal(incoming.divaGates[2].id,child.id);
  assert.equal(incoming.divaGates[2].parent,top.id);
  assert.equal(incoming.divaGates[0].id,"diva-new-t1-g1");
  assert.equal(incoming.divaActiveWorksheet,project.worksheets[0].id);
  assert.equal(incoming.divaWorksheets[0].plots[0].id,project.worksheets[0].plots[0].id);
  project.divaMetadata=incoming.divaMetadata;
  project.gates[1].name="Manually renamed";
  const repeat=revision(); reconcileDivaRevision(project,repeat);
  assert.equal(repeat.divaGates[2].id,child.id);
});
