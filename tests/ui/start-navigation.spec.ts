import { test, expect } from "@playwright/test";
import { clickDemo, clickToolbarAction } from "./helpers";

test("two starting routes, contextual file actions and a reversible sidebar rail", async ({ page }) => {
  await page.setViewportSize({ width: 1080, height: 720 });
  await page.goto("/");
  await expect(page.locator(".start-choice").first()).toHaveAttribute("id", "home-diva");
  await expect(page.locator(".start-choice")).toHaveCount(2);
  await expect(page.locator(".workspace-heading")).toBeHidden();
  await page.screenshot({ path: "artifacts/start-navigation-home.png" });
  await page.evaluate(() => {
    const w = window as any;
    const invoke = w.__TAURI_INTERNALS__.invoke;
    w.pickers = [];
    w.__TAURI_INTERNALS__.invoke = (cmd: string, args: any) => {
      if (cmd === "plugin:dialog|open") { w.pickers.push(args.options); return Promise.resolve(null); }
      return invoke(cmd, args);
    };
  });
  await page.locator("#home-diva").click();
  await page.locator("#home-load").click();
  const pickers = await page.evaluate(() => (window as any).pickers);
  expect(pickers[0].directory).toBe(true);
  expect(pickers[1].filters[0].extensions).toContain("json");
  await expect(page.locator(".start-screen")).toBeVisible();
  await clickDemo(page);
  await expect(page.locator(".start-screen")).toHaveCount(0);
  const fileMenu = page.locator(".toolbar-menu:has(#load)");
  await fileMenu.locator("summary").click();
  await expect(fileMenu.locator("#load")).toBeVisible();
  await expect(fileMenu.locator("button")).toHaveCount(4);
  await expect(fileMenu.locator("#import, #demo, #template, #folder")).toHaveCount(0);
  await page.screenshot({ path: "artifacts/start-navigation-menu.png" });
  await page.keyboard.press("Escape");
  await expect(fileMenu.locator("summary")).toBeFocused();
  const heading = page.locator(".sample-browser-heading");
  const toggle = heading.getByRole("button");
  const sidebar = page.locator(".browser");
  const oldWidth = (await sidebar.boundingBox())!.width;
  await toggle.click();
  await expect(toggle).toHaveAccessibleName("サンプル欄を表示");
  await expect(page.locator("#sample-browser-content")).toBeHidden();
  await expect(toggle).toBeFocused();
  expect((await sidebar.boundingBox())!.width).toBeLessThan(40);
  await toggle.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".sample.selected")).toHaveCount(1);
  expect((await sidebar.boundingBox())!.width).toBe(oldWidth);
  await clickToolbarAction(page, "#start-diva");
  await expect(page.locator(".sample.selected")).toHaveCount(1);
  await page.evaluate(() => { (window as any).__FLOWDESK_TEST_CONFIRM__ = false; });
  await clickToolbarAction(page, "#new-analysis");
  await expect(page.locator(".sample.selected")).toHaveCount(1);
  await page.evaluate(() => { (window as any).__FLOWDESK_TEST_CONFIRM__ = true; });
  await clickToolbarAction(page, "#new-analysis");
  await expect(page.locator("#home-diva")).toBeVisible();
});

test("starting a different measurement replaces the open analysis only after successful import and confirmation", async ({ page }) => {
  await page.goto("/");
  await clickDemo(page);
  await expect(page.locator(".statistics")).toContainText("16,000");
  await page.evaluate(() => {
    const w = window as any;
    const invoke = w.__TAURI_INTERNALS__.invoke;
    w.__FLOWDESK_TEST_CONFIRM__ = false;
    w.__TAURI_INTERNALS__.invoke = async (cmd: string, args: any) => {
      if (cmd === "plugin:dialog|open") return "/test/second-run";
      if (cmd === "request" && args.payload.action === "inspect_source")
        return { xml: [], fcs: [{ path: "/test/second-run/tube.fcs", md5: "new-measurement" }] };
      if (cmd === "request" && args.payload.action === "import") {
        const demo = await invoke("request", { payload: { action: "demo" } });
        demo.samples[0].name = "New measurement tube";
        return { ...demo, divaMetadata: [] };
      }
      return invoke(cmd, args);
    };
  });
  await clickToolbarAction(page, "#start-diva");
  await expect(page.locator(".status")).toContainText("現在の解析を続けます");
  await expect(page.locator(".sample.selected")).toContainText("Demo");
  await page.evaluate(() => { (window as any).__FLOWDESK_TEST_CONFIRM__ = true; });
  await clickToolbarAction(page, "#start-diva");
  await expect(page.locator("#experiment")).toHaveValue("second-run");
  await expect(page.locator(".sample")).toHaveCount(1);
  await expect(page.locator(".sample.selected")).toContainText("New measurement tube");
});
