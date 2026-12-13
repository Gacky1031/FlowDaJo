import { test, expect, type Page } from "@playwright/test";
import { clickDemo, clickToolbarAction } from "./helpers";

const ready = async (page: Page) => {
  await expect(page.locator(".statistics").first()).toContainText("16,000");
  await expect(page.locator(".status")).not.toHaveClass(/pending/);
};
async function gate(page: Page) {
  await page.getByRole("button",{name:"矩形",exact:true}).click();
  const box = (await page.locator(".plot-stage").first().boundingBox())!;
  await page.mouse.move(box.x+90,box.y+65);
  await page.mouse.down();
  await page.mouse.move(box.x+205,box.y+165,{steps:5});
  await page.mouse.up();
  await expect(page.locator("#tree .population")).toHaveCount(2);
  await ready(page);
}
test.beforeEach(async ({page}) => {await page.goto("/"); await clickDemo(page); await ready(page);});

test("Delete only acts on explicit selections; mixed deletion undoes together", async ({page}) => {
  await gate(page);
  await page.locator("[data-select-card]").check();
  await page.keyboard.press("Delete");
  await expect(page.locator("#tree .population")).toHaveCount(2);
  await expect(page.locator(".plot-card")).toHaveCount(0);
  await page.locator("#undo").click();
  await ready(page);
  await page.locator("#tree .population").last().click();
  await page.locator("#select-all-plots").click();
  await page.keyboard.press("Delete");
  await expect(page.locator(".plot-card,.statistics-widget")).toHaveCount(0);
  await expect(page.locator("#tree .population")).toHaveCount(2);
  await page.locator("#undo").click();
  await ready(page);
  await page.locator("#tree .population").last().click();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Delete");
  await expect(page.locator("#tree .population")).toHaveCount(2);
  await page.locator("#tree .population").last().click();
  await page.keyboard.press("Delete");
  await expect(page.locator("#tree .population")).toHaveCount(1);
});

test("compensation drafts survive save, target changes and undo without affecting output",async({page})=>{
  await clickDemo(page); await ready(page);
  await page.locator(".widget-add-menu summary").click();
  await page.locator("#compensation-widget-add").click();
  await expect(page.locator("#find-clipped")).toHaveCount(0);
  const cell = page.locator("[data-comp-matrix]:not(:disabled)").first();
  await page.locator("[data-comp-enabled]").check();
  await cell.fill("3.5");
  await expect(page.locator("#project-save-status")).toContainText("Comp未適用");
  await page.locator("[data-comp-target]:not(:checked)").check();
  await page.locator("button.sample").first().click();
  await ready(page);
  await expect(page.locator("[data-comp-target]:checked")).toHaveCount(1);
  await expect(cell).toHaveValue("13");
  await page.locator("button.sample").last().click();
  await ready(page);
  await expect(cell).toHaveValue("3.5");
  await page.locator("#save").click();
  await expect(page.locator("#project-save-status")).toContainText("保存済み");
  await clickToolbarAction(page,"#load");
  await expect(page.locator("#undo")).toBeDisabled();
  await ready(page);
  await expect(cell).toHaveValue("3.5");
  await expect(page.locator(".sample.selected")).toContainText("Comp OFF");
  await clickToolbarAction(page,"#pdf");
  const preview=page.getByRole("dialog");
  await expect(preview).toContainText("Compensation未適用");
  await expect(preview.locator(".preview-compensation")).toContainText("13.00%");
  await preview.locator("[data-preview-cancel]").click();
  await page.locator("[data-apply-comp-widget]").click();
  await ready(page);
  await expect(page.locator(".sample.selected")).toContainText("Comp ON");
  await page.locator("#undo").click();
  await ready(page);
  await expect(page.locator(".sample.selected")).toContainText("Comp OFF");
  await page.locator("[data-discard-comp]").click();
  await expect(cell).toHaveValue("13");
});

test("review status, gate comparison and Normal-only output",async({page})=>{
  await page.locator("#mark-reviewed").click();
  await expect(page.locator(".review-tools")).toContainText("1/1");
  await gate(page);
  await expect(page.locator(".review-status")).toHaveText("要確認");
  const tree=page.locator("#tree .population").last();
  await tree.click({button:"right"});
  await page.getByRole("menuitem",{name:"個別ゲートに変更…"}).click();
  await page.getByRole("button",{name:"個別ゲートに変更",exact:true}).click();
  await ready(page);
  await tree.click({button:"right"});
  await page.getByRole("menuitem",{name:/個別化前のGlobal/}).click();
  await expect(page.locator("[data-result]")).toContainText("0.00 pt");
  await expect(page.locator(".gate-compare .gate-shape")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await page.locator("#new-sheet").click();
  await page.getByRole("button",{name:/Normal · サンプル比較/}).click();
  await page.locator(".toolbar-menu:has(#report) summary").click();
  await expect(page.locator("#report")).toBeHidden();
  await expect(page.locator("#pdf")).toBeVisible();
});

test("plot settings preview and dot counts reflect all-events mode",async({page})=>{
  await page.setViewportSize({width:1080,height:720});
  await page.locator("[data-plot-options]").click();
  const dialog=page.getByRole("dialog");
  await dialog.locator('[name=allDots]').check();
  await dialog.locator("[name=dotPercent]").fill("25");
  await expect(dialog.locator("canvas")).toBeVisible();
  await expect(dialog.locator("[type=submit]")).toBeInViewport();
  await dialog.locator("[type=submit]").click();
  await ready(page);
  await expect(page.locator("[data-dot-count]")).toContainText("4,000 / 16,000");
});

test("recovery restores a pending matrix after a reload",async({page})=>{
  await page.addInitScript(()=>{(window as any).__FLOWDESK_TEST_RECOVERY__=true;});
  await page.evaluate(()=>{(window as any).__FLOWDESK_TEST_RECOVERY__=true;});
  await page.locator(".widget-add-menu summary").click();
  await page.locator("#compensation-widget-add").click();
  const cell = page.locator("[data-comp-matrix]:not(:disabled)").first();
  await cell.fill("1.23");
  await expect.poll(()=>page.evaluate(async()=> {
    const dbs=await indexedDB.databases();
    return dbs.some(db=>db.name==="flowdajo-recovery");
  })).toBe(true);
  await page.waitForTimeout(300);
  await page.reload();
  await expect(cell).toHaveValue("1.23");
  await expect(page.locator(".sample.selected")).toContainText("Comp OFF");
});
