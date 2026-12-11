import { test, expect } from "@playwright/test";
import { clickDemo } from "./helpers";

test("drag zoom is local to a plot, can be reset, and retains its dot percentage", async ({ page }) => {
  await page.goto("/");
  await clickDemo(page);
  await expect(page.locator(".statistics")).toContainText("16,000", { timeout: 30_000 });
  await page.locator("[data-duplicate]").first().click();
  const plots = page.locator("[data-card]");
  const ready = async () => {
    await expect(page.locator(".plot-stage.invalid")).toHaveCount(0);
    await expect(page.locator(".status")).not.toHaveClass(/pending/);
  };
  await ready();
  const stage = plots.first().locator(".plot-stage");
  const drag = async () => {
    const box = (await stage.boundingBox())!;
    await page.mouse.move(box.x + 192, box.y + 140);
    await page.mouse.down();
    await page.mouse.move(box.x + 84, box.y + 52, { steps: 6 });
    await expect(stage.locator(".plot-zoom-region")).toBeVisible();
    await page.mouse.up();
    await ready();
  };
  const plotResult = () => page.waitForResponse(async (response) =>
    response.url().endsWith("/__test_rpc") && response.request().postDataJSON().action === "worksheet");
  const getResults = async (response: ReturnType<typeof plotResult>) =>
    Object.values((await (await response).json()).data.plots) as any[];
  const zoom = page.getByRole("button", { name: "範囲拡大", exact: true });
  await zoom.click();
  const zoomResponse = plotResult();
  await drag();
  const [zoomed, peer] = await getResults(zoomResponse);
  expect(zoomed.zoomRegion).toBeTruthy();
  expect(zoomed.xRange[1] - zoomed.xRange[0]).toBeLessThan(peer.xRange[1] - peer.xRange[0]);
  expect(peer.zoomRegion).toBeNull();
  await expect(zoom).toHaveAttribute("aria-pressed", "false");
  await expect(stage.locator(".plot-zoom-region")).toHaveCount(0);
  await page.locator("[data-plot-options]").first().click();
  const settings = page.getByRole("dialog", { name: "プロット表示設定" });
  await settings.getByLabel("点の表示割合 (%)").fill("25");
  await settings.getByRole("button", { name: "表示設定を適用" }).click();
  await ready();
  await stage.click({ button: "right", position: { x: 105, y: 45 } });
  const resetResponse = plotResult();
  await page.getByRole("menuitem", { name: "範囲拡大を解除", exact: true }).click();
  await ready();
  const [restored] = await getResults(resetResponse);
  expect(restored.xRange).toEqual(peer.xRange);
  expect(restored.yRange).toEqual(peer.yRange);
  expect(restored.shown).toBe(3000);
  await expect(page.locator(".statistics")).toContainText("16,000");
  await zoom.click();
  await page.keyboard.press("Escape");
  await expect(zoom).toHaveAttribute("aria-pressed", "false");
  await zoom.click();
  await drag();
  await stage.locator('[data-axis-label="x"]').click({ button: "right" });
  const axisDialog = page.getByRole("dialog", { name: "X軸のスケール詳細" });
  const axisResponse = plotResult();
  await axisDialog.getByRole("button", { name: "適用して閉じる" }).click();
  await ready();
  const [afterAxisEdit] = await getResults(axisResponse);
  expect(afterAxisEdit.zoomRegion).toBeNull();
});
