import { test, expect } from "@playwright/test";
import { clickDemo } from "./helpers";

test("bulk plot styles change only edited fields, support undo and zoom below 50%", async ({ page }) => {
  const requests: any[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/__test_rpc")) requests.push(request.postDataJSON());
  });
  await page.goto("/");
  await clickDemo(page);
  await expect(page.locator(".statistics")).toContainText("16,000", { timeout: 30_000 });
  await page.locator("[data-duplicate]").first().click();
  await expect(page.locator(".plot-card")).toHaveCount(2);
  await page.locator("[data-plot-options]").last().click();
  let dialog = page.getByRole("dialog", { name: "プロット表示設定", exact: true });
  await dialog.locator('[name="dotSize"]').fill("3.5");
  await dialog.getByRole("button", { name: "表示設定を適用" }).click();
  await page.locator("[data-mode]").last().selectOption("histogram");
  await page.locator("[data-plot-options]").last().click();
  await expect(dialog.locator('[name="dotSize"]')).toBeHidden();
  await dialog.getByRole("button", { name: "キャンセル" }).click();
  for (const box of await page.locator("[data-select-card]").all()) await box.check();
  await page.locator(".plot-card .grip").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "選択した2プロットの表示設定…", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "プロット表示設定", exact: true });
  await expect(dialog).toContainText("2プロットの表示設定");
  await dialog.locator('[name="blackGateLabels"]').check();
  await dialog.locator('[name="gateLabelFontSizePt"]').fill("12");
  await dialog.getByRole("button", { name: "表示設定を適用" }).click();
  const savePlots = async () => {
    await page.locator("#save").click();
    await expect(page.locator(".status")).toContainText("保存しました", { timeout: 30_000 });
    return requests.findLast((request) => request.action === "save").project.worksheets[0].plots;
  };
  const plots = await savePlots();
  expect(plots.map((plot: any) => plot.mode)).toEqual(["scatter", "histogram"]);
  expect(plots[0].dotSize).not.toBe(3.5);
  expect(plots[1].dotSize).toBe(3.5);
  for (const plot of plots) {
    expect(plot.blackGateLabels).toBe(true);
    expect(plot.gateLabelFontSizePt).toBe(12);
  }
  await page.locator("#undo").click();
  const restored = await savePlots();
  expect(restored.every((plot: any) => !plot.blackGateLabels)).toBe(true);
  await page.locator("#redo").click();
  for (let i = 0; i < 9; i++) await page.locator("#zoom-out").click();
  await expect(page.locator("#zoom-value")).toHaveText("10%");
  await page.locator("#zoom-out").click();
  await expect(page.locator("#zoom-value")).toHaveText("10%");
  await page.locator("#zoom-reset").click();
  await expect(page.locator("#zoom-value")).toHaveText("100%");
});
