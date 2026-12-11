import { test, expect, type Page } from "@playwright/test";
import { clickDemo } from "./helpers";
import { writeFileSync } from "node:fs";

async function drawGate(page: Page) {
  await expect(page.locator(".status")).not.toHaveClass(/pending/);
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "矩形", exact: true }).click();
  const box = (await page.locator(".plot-stage").first().boundingBox())!;
  await page.mouse.move(box.x + 85, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 180, box.y + 185, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator(".statistics tbody tr")).toHaveCount(2);
  await expect(page.locator(".status")).not.toHaveClass(/pending/);
}

test("gate outlines and labels can be forced to black without changing the gate color", async ({ page }) => {
  await page.goto("/");
  await clickDemo(page);
  await expect(page.locator(".statistics")).toContainText("16,000", { timeout: 30_000 });
  await drawGate(page);
  const stage = page.locator(".plot-stage").first();
  const outline = stage.locator("g.gate-shape").first();
  const label = stage.locator("[data-gate-label]").first();
  const gateColor = await outline.getAttribute("stroke");
  expect(gateColor).not.toBe("#000");
  expect(await label.getAttribute("fill")).toBe(gateColor);

  await page.locator("[data-plot-options]").first().click();
  const options = page.getByRole("dialog", { name: "プロット表示設定" });
  await options.locator('[name="blackGateOutlines"]').check();
  await options.getByRole("button", { name: "表示設定を適用" }).click();
  await expect(outline).toHaveAttribute("stroke", "#000");
  expect(await label.getAttribute("fill")).toBe(gateColor);

  await page.locator("[data-plot-options]").first().click();
  await options.locator('[name="blackGateLabels"]').check();
  await options.getByRole("button", { name: "表示設定を適用" }).click();
  await expect(label).toHaveAttribute("fill", "#000");

  await page.locator("[data-plot-options]").first().click();
  await options.locator('[name="blackGateOutlines"]').uncheck();
  await options.locator('[name="blackGateLabels"]').uncheck();
  await options.getByRole("button", { name: "表示設定を適用" }).click();
  await expect(outline).toHaveAttribute("stroke", gateColor!);
  await expect(label).toHaveAttribute("fill", gateColor!);
});

test("plot context menu copies only that plot to the clipboard as a PNG", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await clickDemo(page);
  await expect(page.locator(".statistics")).toContainText("16,000", { timeout: 30_000 });
  await drawGate(page);
  const stage = page.locator(".plot-stage").first();
  const box = (await stage.boundingBox())!;
  await page.mouse.click(box.x + box.width - 50, box.y + 60, { button: "right" });
  await page.getByRole("menuitem", { name: "このプロットをクリップボードにコピー" }).click();
  await expect(page.locator(".status, .toast, [role=status]").filter({ hasText: "クリップボードにコピーしました" }).first()).toBeVisible();
  const image = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const blob = await item.getType("image/png");
    const bitmap = await createImageBitmap(blob);
    return { types: item.types, width: bitmap.width, height: bitmap.height };
  });
  expect(image.types).toEqual(["image/png"]);
  expect(image.width).toBeGreaterThanOrEqual(box.width);
  expect(image.height).toBeGreaterThanOrEqual(box.height);
  expect(image.height).toBeLessThan(box.height * 2.5);
});

test("clipboard PNG uses fine default points and restores them after an override", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await clickDemo(page);
  await expect(page.locator(".statistics")).toContainText("16,000", { timeout: 30_000 });
  const copy = async () => {
    await navigatorClipboardText(page, "before plot copy");
    await page.keyboard.press("Control+c");
    await expect.poll(async () => page.evaluate(async () => (await navigator.clipboard.read())[0].types.includes("image/png"))).toBe(true);
    return await page.evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      const bitmap = await createImageBitmap(await item.getType("image/png"));
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(bitmap, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let pointAlpha = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 2] > data[i] + 20) pointAlpha += data[i + 3];
      }
      return pointAlpha;
    });
  };
  const edit = async (size: string) => {
    await page.locator("[data-plot-options]").first().click();
    const dialog = page.getByRole("dialog", { name: "プロット表示設定" });
    await dialog.locator('[name="dotSize"]').fill(size);
    await dialog.getByRole("button", { name: "表示設定を適用" }).click();
    await expect(page.locator(".status")).not.toHaveClass(/pending/);
  };
  const fine = await copy();
  expect(fine).toBeGreaterThan(0);
  await edit("1.6");
  expect(await copy()).toBeGreaterThan(fine);
  await edit("");
  expect(await copy()).toBe(fine);
});

test("transparent PNG copying preserves axes under zoom, combines selection and supports Ctrl+C", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await clickDemo(page);
  await expect(page.locator(".statistics")).toContainText("16,000", { timeout: 30_000 });
  await expect(page.locator(".status")).not.toHaveClass(/pending/, { timeout: 30_000 });
  const image = async () => page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const blob = await item.getType("image/png");
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width; canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const rows = Array.from({ length: canvas.height }, (_, row) => {
      let count = 0;
      for (let x = 50; x < canvas.width - 20; x++) {
        const i = (row * canvas.width + x) * 4;
        if (pixels[i + 3] > 50 && pixels[i] < 100 && pixels[i + 1] < 100 && pixels[i + 2] < 100) count++;
      }
      return count;
    });
    const occupiedColumns = Array.from({ length: canvas.width }, (_, x) => {
      for (let y = 0; y < canvas.height; y++) {
        if (pixels[(y * canvas.width + x) * 4 + 3]) return true;
      }
      return false;
    });
    bitmap.close();
    return { width: canvas.width, height: canvas.height, cornerAlpha: pixels[3], occupiedColumns, rows, url: canvas.toDataURL() };
  });
  const copyFromMenu = async (multiple = false) => {
    await navigatorClipboardText(page, "before menu copy");
    await page.locator(".plot-card .grip").first().click({ button: "right" });
    await page.getByRole("menuitem", { name: multiple ? "選択した2プロットをクリップボードにコピー (Ctrl+C)" : "このプロットをクリップボードにコピー", exact: true }).click();
    await expect(page.locator(".status")).toContainText("クリップボードにコピーしました");
    await expect.poll(async () => page.evaluate(async () => (await navigator.clipboard.read())[0].types.includes("image/png"))).toBe(true);
  };
  await copyFromMenu();
  const full = await image();
  expect(full.cornerAlpha).toBe(0);
  for (let i = 0; i < 6; i++) await page.locator("#zoom-out").click();
  await expect(page.locator("#zoom-value")).toHaveText("40%");
  await copyFromMenu();
  const small = await image();
  expect(Math.abs(small.width - full.width)).toBeLessThanOrEqual(2);
  expect(Math.abs(small.height - full.height)).toBeLessThanOrEqual(2);
  expect(small.cornerAlpha).toBe(0);
  const titleRow = (source: typeof full) => source.rows.findLastIndex((count) => count > 2);
  expect(Math.abs(titleRow(small) - titleRow(full))).toBeLessThanOrEqual(2);
  expect(titleRow(small)).toBeGreaterThan(small.height - 25);
  writeFileSync("artifacts/clipboard-transparent-zoom.png", Buffer.from(small.url.split(",")[1], "base64"));

  await page.locator("[data-duplicate]").first().click();
  await expect(page.locator(".status")).not.toHaveClass(/pending/, { timeout: 30_000 });
  for (const box of await page.locator("[data-select-card]").all()) await box.check();
  await page.getByRole("button", { name: "サイズ統一", exact: true }).click();
  const sizeDialog = page.getByRole("dialog", { name: "選択プロットのサイズを統一" });
  const width = await sizeDialog.getByRole("spinbutton", { name: "幅 (px)" }).inputValue();
  await expect(sizeDialog.getByRole("spinbutton", { name: "高さ (px)" })).toHaveValue(width);
  await sizeDialog.getByRole("button", { name: "サイズを統一" }).click();
  const plotAreas = await page.locator(".plot-stage clipPath rect").evaluateAll((rects) =>
    rects.map((rect) => [rect.getAttribute("width"), rect.getAttribute("height")]));
  expect(plotAreas).toHaveLength(2);
  for (const [areaWidth, areaHeight] of plotAreas) expect(areaWidth).toBe(areaHeight);
  await copyFromMenu(true);
  const combined = await image();
  const center = Math.floor(combined.width / 2);
  const leftEdge = combined.occupiedColumns.lastIndexOf(true, center);
  const rightEdge = combined.occupiedColumns.indexOf(true, center + 1);
  expect(center - leftEdge).toBeGreaterThan(0);
  expect(rightEdge - center).toBeGreaterThan(0);
  expect(rightEdge - leftEdge - 1).toBeLessThanOrEqual(9);
  expect(combined.width).toBeLessThan(2 * Number(width));
  expect(combined.cornerAlpha).toBe(0);
  await navigatorClipboardText(page, "before shortcut");
  await page.keyboard.press("Control+c");
  await expect.poll(async () => page.evaluate(async () => (await navigator.clipboard.read())[0].types.includes("image/png"))).toBe(true);
  const shortcut = await image();
  expect(shortcut.width).toBe(combined.width);
  expect(shortcut.height).toBe(combined.height);
  writeFileSync("artifacts/clipboard-multiple-transparent.png", Buffer.from(shortcut.url.split(",")[1], "base64"));
  // Text editing keeps the platform's ordinary text-copy behavior.
  await page.locator("#experiment").fill("Copy text normally");
  await page.locator("#experiment").selectText();
  await page.keyboard.press("Control+c");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("Copy text normally");
  await page.locator("#zoom-reset").click();
  await page.locator("[data-mode]").first().selectOption("contour");
  await expect(page.locator(".status")).not.toHaveClass(/pending/, { timeout: 30_000 });
  await expect(page.locator(".plot-error:visible")).toHaveCount(0);
  await page.locator(".plot-stage").first().screenshot({ path: "artifacts/contour-gaussian-estimate.png" });
});

async function navigatorClipboardText(page: Page, text: string) {
  await page.evaluate((text) => navigator.clipboard.writeText(text), text);
}
