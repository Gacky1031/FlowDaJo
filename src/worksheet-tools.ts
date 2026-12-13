import type { Project, Sample, Worksheet, WorksheetPlot, WorksheetWidget, PrintPage } from "./types";
import { a4Page, gateAppliesToSample } from "./model";

export type Item = WorksheetPlot | WorksheetWidget;
export const pageSize = (page: Pick<PrintPage, "orientation" | "scale">) => {
  const scale = page.scale ?? 1;
  return page.orientation === "portrait"
    ? { width: a4Page.short * scale, height: a4Page.long * scale }
    : { width: a4Page.long * scale, height: a4Page.short * scale };
};
const overlaps = (a: Item, b: Pick<Item, "left" | "top" | "width" | "height">, gap = 0) =>
  a.left < b.left + b.width + gap && b.left < a.left + a.width + gap &&
  a.top < b.top + b.height + gap && b.top < a.top + a.height + gap;

export function pageCoverage(item: Item, page: PrintPage) {
  const frame = { ...page, ...pageSize(page) };
  if (!overlaps(item, frame)) return "outside";
  return item.left >= page.left && item.top >= page.top &&
    item.left + item.width <= page.left + frame.width &&
    item.top + item.height <= page.top + frame.height ? "inside" : "partial";
}

// Prefer free space inside an existing page. Never move the user's existing cards.
export function placeWidget(ws: Worksheet, widget: WorksheetWidget) {
  const occupied = [...ws.plots, ...(ws.widgets ?? [])].filter(w => w !== widget);
  const sorted = (values: number[]) => [...new Set(values)].sort((a,b) => a-b);
  for (const page of ws.printPages ?? []) {
    const local = occupied.filter(w => pageCoverage(w, page) !== "outside");
    const xs = sorted([page.left + 16, ...local.map(w => w.left + w.width + 12)]);
    const ys = sorted([page.top + 16, ...local.map(w => w.top + w.height + 12)]);
    for (const top of ys) for (const left of xs) {
      const candidate = { ...widget, left, top };
      // A shorter, scrollable matrix fits beside a plot above the statistics table.
      if (widget.type === "compensation") {
        const limit = Math.min(page.top + pageSize(page).height, ...local.filter(i =>
          i.top > top && i.left < left + candidate.width && i.left + i.width > left).map(i => i.top));
        candidate.height = Math.max(320, Math.min(candidate.height,limit-top-12));
      }
      if (pageCoverage(candidate, page) === "inside" && !occupied.some(other => overlaps(candidate, other, 8))) {
        Object.assign(widget, { left, top, height:candidate.height });
        return;
      }
    }
  }
  if (occupied.some(w => overlaps(widget, w))) {
    widget.left = 24;
    widget.top = Math.max(...occupied.map(w => w.top + w.height)) + 16;
  }
}

export function printChecks(ws: Worksheet, includePlots: boolean, drafts: number) {
  const items = [...(includePlots ? ws.plots : []), ...(ws.widgets ?? [])];
  const pages = ws.printPages ?? [];
  const clipped = items.filter(item => pages.some(p => pageCoverage(item,p) === "partial"));
  const outside = items.filter(item => pages.every(p => pageCoverage(item,p) === "outside"));
  const empty = pages.filter(page => !items.some(item => pageCoverage(item,page) !== "outside"));
  const warnings = [
    clipped.length && `一部が印刷枠外 ${clipped.length}件（枠内のみ印刷）`,
    outside.length && `完全に印刷枠外 ${outside.length}件`,
    empty.length && `空の印刷枠 ${empty.length}件`,
    drafts && `Compensation未適用 ${drafts}件。解析・PDFは適用済みの設定を使用します`,
  ].filter(Boolean).join(" · ");
  return { warnings, issues: [...clipped,...outside] };
}

function analysisKey(project: Project, sample: Sample) {
  return JSON.stringify([sample.compensation, project.gates
    .filter(g => gateAppliesToSample(g, sample.id))
    .map(({ color, ...gate }) => gate)]);
}
export function updateReviews(before: Project, after: Project) {
  const prior = new Map(before.samples.map(s => [s.id, s]));
  for (const s of after.samples) {
    const old = prior.get(s.id);
    if (s.review === "done" && old?.review === "done" &&
        analysisKey(before, old) !== analysisKey(after, s)) s.review = "recheck";
  }
}
export function reviewLabel(s: Sample) {
  return s.review === "done" ? "完了" : s.review === "working" ? "確認中" :
    s.review === "recheck" ? "要確認" : "未確認";
}
