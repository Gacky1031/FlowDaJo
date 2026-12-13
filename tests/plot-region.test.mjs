import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rWorker } from "./r-worker.mjs";

test("zoom clips events and dot percentage thins the drawing without changing population counts", async () => {
  const w = rWorker(mkdtempSync(join(tmpdir(), "flowdajo-plot-region-")));
  try {
    const sample = (await w.call({ action: "demo" })).samples[0];
    const axis = (channel) => ({ channel, scale: "linear", w: .5, t: 262144, m: 4.5, a: 0 });
    const card = { id: "p", sampleId: "active", population: [], mode: "scatter", x: axis("FSC-A"), y: axis("SSC-A") };
    const gate = { id: "p1", parent: "root", sampleId: sample.id, scope: "global", type: "rectangle", name: "P1",
      x: card.x, y: card.y, bounds: [10000, 70000, 5000, 85000] };
    const project = { schema: "flowdesk-r/1", samples: [sample], gates: [gate] };
    const analyze = async (options) => {
      const result = await w.call({ action: "worksheet", project, sampleId: sample.id, plots: [{ ...card, ...options }] });
      assert.equal(Object.keys(result.errors).length, 0);
      return { plot: result.plots.p, stats: result.stats };
    };
    const baseline = await analyze({});
    assert.equal(baseline.plot.shown, 12000);
    assert.equal((await analyze({allDots:true})).plot.shown,16000);
    assert.equal((await analyze({allDots:true,dotPercent:25})).plot.shown,4000);
    const thinned = await analyze({ dotPercent: 25 });
    assert.equal(thinned.plot.xValues.length, 3000);
    assert.deepEqual(thinned.stats, baseline.stats);
    assert.deepEqual((await analyze({ dotPercent: 25 })).plot.xValues, thinned.plot.xValues);
    assert.equal((await analyze({ dotPercent: 0 })).plot.shown, 0);
    const subrange = (axis, [lo, hi]) => ({ ...axis, min: lo + .2 * (hi - lo), max: hi - .2 * (hi - lo) });
    const zoomRegion = { x: subrange(card.x, baseline.plot.xRange), y: subrange(card.y, baseline.plot.yRange) };
    const { plot, stats } = await analyze({ zoomRegion, dotPercent: 25 });
    assert.deepEqual(stats, baseline.stats);
    assert.equal(plot.total, baseline.plot.total);
    assert.deepEqual(plot.baseXRange, baseline.plot.xRange);
    assert.deepEqual(plot.baseYRange, baseline.plot.yRange);
    for (const [axis, values] of [[zoomRegion.x, plot.xValues], [zoomRegion.y, plot.yValues]]) {
      assert.ok(values.length > 0 && values.length <= 3000);
      assert.ok(values.every((value) => value >= axis.min && value <= axis.max));
    }
    const histogram = await analyze({ mode: "histogram", zoomRegion: { x: zoomRegion.x } });
    assert.ok(histogram.plot.zoomRegion);
    assert.ok(histogram.plot.yRange[1] > 1);
    assert.deepEqual(histogram.stats, baseline.stats);
    assert.deepEqual(histogram.plot.histogram, (await analyze({ mode: "histogram" })).plot.histogram);
    const density = await analyze({ mode: "pseudocolor" });
    const sparseDensity = await analyze({ mode: "pseudocolor", dotPercent: 10 });
    assert.deepEqual(sparseDensity.plot.density, density.plot.density);
    assert.equal(sparseDensity.plot.pointDensity.length, 1200);
    const stale = await analyze({ zoomRegion, x: axis("FITC-A") });
    assert.equal(stale.plot.zoomRegion, null);
  } finally { w.close(); }
});
