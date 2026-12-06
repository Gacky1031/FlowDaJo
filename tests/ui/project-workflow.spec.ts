import { test, expect as baseExpect, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { clickToolbarAction } from "./helpers";

const expect = baseExpect.configure({ timeout: 30_000 });

async function pickers(page: Page, folder: string, original: string, copy: string) {
  await page.evaluate(({ folder, original, copy }) => {
    const w = window as any;
    const invoke = w.__TAURI_INTERNALS__.invoke;
    w.saveDialogs = 0;
    w.__TAURI_INTERNALS__.invoke = (cmd: string, args: any) => {
      if (cmd === "plugin:dialog|open") return Promise.resolve(args.options.directory ? folder : original);
      if (cmd === "plugin:dialog|save") return Promise.resolve(++w.saveDialogs === 1 ? original : copy);
      return invoke(cmd, args);
    };
  }, { folder, original, copy });
}

test("DIVA resume, protected append, explicit refresh, Save As and pinned Global selections", async ({ page }) => {
  test.setTimeout(160_000);
  const root = mkdtempSync(join(tmpdir(), "flowdajo-history-"));
  const folder = join(root, "experiment"), original = join(root, "analysis.json"), copy = join(root, "comparison.json");
  mkdirSync(folder);
  const mac = process.platform === "darwin";
  const cmd = "if(.Platform$OS.type=='windows') invisible(Sys.setlocale('LC_CTYPE','English_United States.utf8')); source('r/core.R',encoding='UTF-8'); args<-commandArgs(TRUE); for(i in 1:2) write.FCS(demo_frame(seed=i,n=256L),args[i])";
  execFileSync(resolve(mac ? "src-tauri/runtime/R/bin/exec/R" : "src-tauri/runtime/R/bin/Rscript.exe"),
    [...(mac ? ["--vanilla","--slave","-e",cmd,"--args"] : ["--vanilla","-e",cmd]),join(folder,"a.fcs"),join(root,"b.fcs")],
    { env: { ...process.env, R_HOME: resolve("src-tauri/runtime/R"), LANG: mac ? "C.UTF-8" : "C", LC_ALL: mac ? "C.UTF-8" : "C" } });
  writeFileSync(join(folder,"source.xml"), `<bdfacs><experiment name="Test run">
    <acquisition_worksheets><worksheet_template name="Gating"><gates><gate fullname="All Events\\P1"><region type="RECTANGLE_REGION" xparm="FSC-A" yparm="SSC-A"><points><point x="10" y="20"/><point x="99999" y="90000"/></points></region></gate></gates></worksheet_template></acquisition_worksheets>
    <worksheet_config active_acquisition_template="Gating"><worksheet name="Gating" type="ACQUISITION_TEMPLATE"><worksheet_element type="DOTPLOT"><plot><parameters xParam="FSC-A" yParam="SSC-A"/></plot></worksheet_element></worksheet></worksheet_config>
    </experiment></bdfacs>`);
  const actions: string[] = [];
  page.on("request", req => { if (req.url().endsWith("/__test_rpc")) actions.push(req.postDataJSON().action); });
  await page.goto("/");
  await pickers(page, folder, original, copy);
  await page.locator("#home-diva").click();
  await expect(page.locator("#experiment")).toHaveValue("Test run");
  await expect(page.locator(".sample")).toHaveCount(1);
  await page.locator("#save").click();
  await expect(page.locator("#project-save-status")).toContainText("保存済み");
  const old = JSON.parse(readFileSync(original, "utf8"));
  old.name = "Legacy analysis";
  const gate = old.gates[0], originalBound = gate.bounds[0];
  gate.bounds[0] = 321;
  old.worksheets[0].plots[0].x.min = 123;
  old.worksheets[0].plots[0].x.autoRange = false;
  old.samples[0].compensation.enabled = !old.samples[0].compensation.enabled;
  delete old.experimentSources; delete old.savedAt; delete old.activeSampleId;
  old.divaMetadata.forEach((m: any) => delete m.md5);
  writeFileSync(original, JSON.stringify(old));
  await clickToolbarAction(page, "#load");
  await expect(page.locator("#experiment")).toHaveValue("Legacy analysis");
  renameSync(join(root,"b.fcs"),join(folder,"b.fcs"));
  const xml = join(folder, "source.xml");
  writeFileSync(xml, readFileSync(xml,"utf8").replace("</experiment>", '<specimen name="extra"><tube name="Tube B"><data_filename>b.fcs</data_filename></tube></specimen></experiment>'));
  await clickToolbarAction(page, "#folder");
  const reimport = page.getByRole("dialog", {name:"現在の解析に取り込んだ実験です"});
  await expect(reimport.getByRole("button").first()).toBeFocused();
  await reimport.getByRole("button",{name:/新しいサンプルだけ追加/}).click();
  await expect(page.locator(".sample")).toHaveCount(2);
  await page.keyboard.press("Control+s");
  await expect(page.locator("#project-save-status")).toContainText("保存済み");
  const saved = JSON.parse(readFileSync(original, "utf8"));
  expect(saved.gates[0].bounds[0]).toBe(321);
  expect(saved.samples[0].compensation).toEqual(old.samples[0].compensation);
  expect(saved.worksheets[0].plots[0].x.min).toBe(123);
  expect(await page.evaluate(()=>(window as any).saveDialogs)).toBe(1);

  await page.locator(".sample").nth(1).click();
  const owner = await page.locator(".sample.selected").getAttribute("data-sample");
  await page.locator("[data-select-card]").first().check();
  await page.locator("[data-select-widget]").first().check();
  await page.locator(".statistics-widget").first().click({button:"right", position:{x:10,y:10}});
  await page.getByRole("menuitem",{name:/比較用のNormal/}).click();
  await page.getByRole("button",{name:/新しいNormalシート/}).click();
  await expect(page.locator("#sheet-name")).toHaveValue("サンプル比較");
  await expect(page.locator("[data-select-card]").first()).toBeChecked();
  await expect(page.locator("[data-select-widget]").first()).toBeChecked();
  await page.locator(".worksheet-actions-menu > summary").click();
  await page.locator("#batch-plots-sheet").click();
  await page.locator("#batch-plots-apply").click();
  await expect(page.locator(".plot-card")).toHaveCount(2);
  await clickToolbarAction(page, "#save-as");
  await expect(page.locator("#project-save-status")).toContainText("保存済み");
  const normal = JSON.parse(readFileSync(copy, "utf8"));
  expect(normal.activeSampleId).toBe(owner);
  expect(normal.worksheets[0].plots[0].sampleId).toBe("active");
  expect(normal.worksheets[1].plots[0].sampleId).toBe(owner);
  expect(normal.worksheets[1].widgets[0].sampleId).toBe(owner);
  expect(normal.worksheets[1].widgets).toHaveLength(2);
  expect(saved.worksheets).toHaveLength(1);

  await page.reload();
  await pickers(page, folder, original, copy);
  await expect(page.locator(".recent-analysis")).toHaveCount(2);
  await expect(page.locator(".start-choice").first()).toHaveAttribute("id", "home-load");
  const imports = actions.filter(a => a === "import").length;
  await page.locator("#home-diva").click();
  const matches = page.getByRole("dialog",{name:"この実験には保存済みの解析があります"});
  await expect(matches.getByRole("button",{name:/解析を再開/})).toHaveCount(2);
  await matches.getByRole("button",{name:/解析を再開.*comparison\.json/}).click();
  await expect(page.locator("#sheet-name")).toHaveValue("サンプル比較");
  await expect(page.locator(".sample.selected")).toHaveAttribute("data-sample",owner!);
  expect(actions.filter(a=>a==="import")).toHaveLength(imports);
  await page.locator(".sample").first().click();
  await page.locator("[data-sheet]").first().click();
  await page.reload();
  await pickers(page, folder, original, copy);
  await page.locator(".recent-analysis").first().click();
  await expect(page.locator("#sheet-name")).toHaveValue("Gating · Test run");
  await expect(page.locator(".sample.selected")).toHaveAttribute("data-sample", saved.samples[0].id);
  await clickToolbarAction(page, "#folder");
  await reimport.getByRole("button",{name:/DIVAの設定を再取り込み/}).click();
  await expect(page.locator("#project-save-status")).toHaveText("未保存の変更");
  await page.keyboard.press("Control+s");
  await expect(page.locator("#project-save-status")).toContainText("保存済み");
  const refreshed = JSON.parse(readFileSync(copy,"utf8"));
  expect(refreshed.gates).toHaveLength(1);
  expect(refreshed.worksheets).toHaveLength(2);
  expect(refreshed.gates[0].bounds[0]).toBe(originalBound);
  expect(refreshed.gates[0].id).toBe(gate.id);
  expect(JSON.parse(readFileSync(original,"utf8")).gates[0].bounds[0]).toBe(321);
  await clickToolbarAction(page, "#start-diva");
  await expect(reimport.getByRole("button", {name:/新しいサンプルだけ追加/})).toHaveCount(0);
  await reimport.getByRole("button",{name:/同じデータで別の解析/}).click();
  await expect(page.locator("#experiment")).toHaveValue("Test run 別解析");
  await expect(page.locator("#project-save-status")).toHaveText("未保存の変更");
});
