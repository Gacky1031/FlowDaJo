import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { rWorker } from "./r-worker.mjs";

test("worksheet plot margins and typography shrink with the full chart", () => {
  const script = String.raw`
    assign("%||%",function(x,y)if(is.null(x))y else x)
    dispatch <- function(req)NULL
    source("r/worksheet.R")
    pdf(tempfile(fileext=".pdf"),width=8,height=8)
    card <- list(width=344,height=314)
    data <- list(mode="scatter")
    measured <- list()
    draw_card <- function(...) {
      plot.new(); plot.window(c(0,1),c(0,1))
      measured[[length(measured)+1L]] <<- list(area=par("pin")/par("fin"),ps=par("ps"))
    }
    draw_child_gates <- function(...)NULL
    for(factor in c(1,.5,.25)) {
      par(fig=c(0,.5*factor,0,.5*factor),new=FALSE)
      draw_worksheet_card(card,data,list())
    }
    stopifnot(isTRUE(all.equal(measured[[1]]$area,measured[[2]]$area)),
      isTRUE(all.equal(measured[[1]]$area,measured[[3]]$area)),
      all(measured[[3]]$area>.65),
      abs(measured[[2]]$ps-measured[[1]]$ps/2)<=1,
      abs(measured[[3]]$ps-measured[[1]]$ps/4)<=1)
    card$width <- card$height <- 330
    par(fig=c(0,.5,0,.5),new=FALSE)
    draw_worksheet_card(card,data,list())
    stopifnot(abs(diff(measured[[4]]$area))<1e-8)
    dev.off()
  `;
  const mac = process.platform === "darwin";
  execFileSync(resolve(mac ? "src-tauri/runtime/R/bin/exec/R" : "src-tauri/runtime/R/bin/Rscript.exe"),
    mac ? ["--vanilla", "--slave"] : ["--vanilla", "-"], {
      input: script,
      env: { ...process.env, R_HOME: resolve("src-tauri/runtime/R"), R_LIBS_USER: resolve("src-tauri/runtime/R/library") },
    });
});

test("A4 six-row four-column worksheets export all 24 plots in either orientation", async () => {
  const storage = process.env.FLOWDAJO_DENSE_PRINT_ARTIFACTS
    ? resolve(process.env.FLOWDAJO_DENSE_PRINT_ARTIFACTS) : mkdtempSync(join(tmpdir(), "flowdajo-dense-print-"));
  mkdirSync(storage, { recursive: true });
  const worker = rWorker(storage);
  try {
    const sample = (await worker.call({ action: "demo" })).samples[0];
    const axis = (channel) => ({ channel, scale: "linear", w: .5, t: 262144, m: 4.5, a: 0 });
    const gate = { id: "g", name: "Lymphocytes", parent: "root", sampleId: sample.id, type: "rectangle",
      x: axis("FSC-A"), y: axis("SSC-A"), color: "#c33c54", bounds: [20000, 120000, 10000, 100000] };
    const project = { schema: "flowdesk-r/1", name: "24 plots", samples: [sample], gates: [gate], selectedGate: "root" };
    const plots = Array.from({ length: 24 }, (_, i) => ({ id: `p${i}`, mode: "scatter", sampleId: "active", population: [],
      left: 40 + i % 4 * 360, top: 44 + Math.floor(i / 4) * 330, width: 344, height: 314,
      x: axis("FSC-A"), y: axis("SSC-A"), blackGateLabels: true, gateLabelFontSizePt: 10 }));
    for (const orientation of ["portrait", "landscape"]) {
      const path = join(storage, `a4-6x4-${orientation}.pdf`);
      const result = await worker.call({ action: "worksheet_pdf", project, sampleId: sample.id, plots,
        printPages: [{ id: "page", left: 0, top: 0, orientation, scale: orientation === "portrait" ? 2 : 2.65 }], path });
      assert.equal(result.pages, 1);
      assert.equal(result.plots, 24);
      assert.equal(result.outside, 0);
      assert.ok(statSync(path).size > 10000);
    }
  } finally { worker.close(); }
});
