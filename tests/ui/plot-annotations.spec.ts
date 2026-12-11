import { test, expect } from "@playwright/test";
import { clickDemo, clickToolbarAction } from "./helpers";

test("plot title, axis titles and ticks can be hidden and restored from plot settings", async ({ page }) => {
  await page.goto("/");
  await clickDemo(page);
  await expect(page.locator(".statistics")).toContainText("16,000", { timeout: 30_000 });
  await expect(page.locator(".status")).not.toHaveClass(/pending/);
  const stage = page.locator(".plot-stage").first();
  const pixels = () => stage.locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
    const copy = document.createElement("canvas");
    copy.width = canvas.width;
    copy.height = canvas.height;
    const ctx = copy.getContext("2d")!;
    ctx.drawImage(canvas, 0, 0);
    // Compare the annotations independently of antialiasing at overlapping points.
    const clip = canvas.parentElement!.querySelector("clipPath rect")!;
    const ratio = canvas.width / canvas.clientWidth;
    const [x, y, width, height] = ["x", "y", "width", "height"].map((name) => Number(clip.getAttribute(name)) * ratio);
    ctx.clearRect(Math.floor(x), Math.floor(y), Math.ceil(width) + 1, Math.ceil(height) + 1);
    return copy.toDataURL();
  });
  const initial = await pixels();
  await expect(stage.locator(".axis-x")).toBeVisible();
  await expect(stage.locator(".axis-y")).toBeVisible();

  const options = page.getByRole("dialog", { name: "プロット表示設定" });
  const setAll = async (checked: boolean) => {
    await page.locator("[data-plot-options]").first().click();
    for (const name of ["showPlotTitle", "showXTitle", "showYTitle", "showTicks"]) {
      const box = options.locator(`[name="${name}"]`);
      await expect(box).toBeChecked({ checked: !checked });
      await box.setChecked(checked);
    }
    await options.getByRole("button", { name: "表示設定を適用" }).click();
  };

  await setAll(false);
  await expect(stage).toHaveClass(/hide-x-title/);
  await expect(stage).toHaveClass(/hide-y-title/);
  await expect(stage.locator(".axis-x")).toBeHidden();
  await expect(stage.locator(".axis-y")).toBeHidden();
  await expect.poll(pixels).not.toBe(initial);

  await setAll(true);
  await expect(stage.locator(".axis-x")).toBeVisible();
  await expect(stage.locator(".axis-y")).toBeVisible();
  await expect.poll(pixels).toBe(initial);
});

test("plot and statistics titles offer a short form and PDF preview can fit fonts", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await clickDemo(page);
  await expect(page.locator(".statistics")).toContainText("16,000", { timeout: 60_000 });
  const canvas = page.locator(".plot-stage canvas").first();
  const statsTitle = page.locator("[data-statistics-title]");
  await expect(canvas).toHaveAttribute("aria-label", /Demo .*All events/);
  await expect(statsTitle).toHaveText(/Demo .*All events/);
  await page.locator("[data-plot-options]").first().click();
  const plotOptions = page.getByRole("dialog", { name: "プロット表示設定" });
  await plotOptions.getByLabel("タイトルの内容").selectOption("population");
  await plotOptions.getByRole("button", { name: "表示設定を適用" }).click();
  await expect(canvas).toHaveAttribute("aria-label", "All events");
  await page.getByRole("button", { name: "統計ウィジェットの表示項目を設定" }).click();
  const statsOptions = page.getByRole("dialog", { name: "統計ウィジェットの表示項目" });
  await statsOptions.getByLabel("タイトルの内容").selectOption("population");
  await statsOptions.getByRole("button", { name: "適用", exact: true }).click();
  await expect(statsTitle).toHaveText("All events");

  await clickToolbarAction(page, "#pdf");
  const preview = page.getByRole("dialog", { name: "ワークシート印刷プレビュー" });
  await preview.getByRole("checkbox", { name: "印刷枠に合わせてフォントを自動調整" }).check();
  const request = page.waitForRequest((request) => request.url().endsWith("/__test_rpc") &&
    request.postDataJSON().action === "worksheet_pdf");
  await preview.getByRole("button", { name: "PDFを保存…" }).click();
  expect((await request).postDataJSON().autoFitFonts).toBe(true);
  await expect(page.locator(".status")).toContainText("PDFを保存しました", { timeout: 45_000 });
});
