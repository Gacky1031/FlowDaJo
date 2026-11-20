const FONT = "Segoe UI, Arial, sans-serif";
const MAX_PLOT_GAP = 8;
const COMPOSITE_PADDING = 4;

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("ゲート表示を画像に変換できませんでした"));
    image.src = url;
  });
}

// Composes the on-screen plot, gate overlay and axis names on a transparent canvas.
async function plotStageCanvas(stage: HTMLElement): Promise<CanvasRenderingContext2D> {
  const source = stage.querySelector("canvas");
  const w = stage.clientWidth;
  const h = stage.clientHeight;
  if (!source || w <= 0 || h <= 0) throw new Error("コピーできるプロットがありません");
  const ratio = source.width / w || 1;
  const out = document.createElement("canvas");
  out.width = Math.round(w * ratio);
  out.height = Math.round(h * ratio);
  const ctx = out.getContext("2d");
  if (!ctx) throw new Error("画像を作成できません");
  ctx.drawImage(source, 0, 0, out.width, out.height);

  const svg = stage.querySelector("svg");
  if (svg) {
    const copy = svg.cloneNode(true) as SVGSVGElement;
    copy.querySelectorAll("[data-handle]").forEach((item) => item.remove());
    copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    copy.setAttribute("width", String(w));
    copy.setAttribute("height", String(h));
    copy.setAttribute("font-family", FONT);
    const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
    ctx.drawImage(await loadImage(url), 0, 0, out.width, out.height);
  }

  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.fillStyle = "#1f2a30";
  ctx.font = `600 11px ${FONT}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  for (const label of stage.querySelectorAll<HTMLElement>(".axis-label")) {
    if (getComputedStyle(label).display === "none") continue;
    const text = (label.firstChild?.textContent ?? label.textContent ?? "").trim();
    if (!text) continue;
    // Match the plot's logical margins, independently of CSS zoom and the
    // rotated button's screen-space rectangle (which can be rounded by WebView).
    const vertical = label.classList.contains("axis-y");
    const labelWidth = Number.parseFloat(label.style.width) || w - 100;
    const x = vertical ? 14 : (Number.parseFloat(label.style.left) || 70) + labelWidth / 2;
    const y = vertical ? Number.parseFloat(label.style.top) || h / 2 : h - 12;
    if (vertical) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(text, 0, 0, label.clientWidth);
      ctx.restore();
    } else ctx.fillText(text, x, y, Math.max(1, labelWidth));
  }

  return ctx;
}

function pngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("PNGを作成できません"))), "image/png"),
  );
}

export async function plotStageBlob(stage: HTMLElement): Promise<Blob> {
  return pngBlob((await plotStageCanvas(stage)).canvas);
}

function visibleBounds(context: CanvasRenderingContext2D) {
  const { width, height } = context.canvas;
  const pixels = context.getImageData(0, 0, width, height).data;
  let left = width, top = height, right = 0, bottom = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!pixels[(y * width + x) * 4 + 3]) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x + 1);
      bottom = y + 1;
    }
  }
  return right > left ? { left, top, width: right - left, height: bottom - top } : { left: 0, top: 0, width, height };
}

// Remove blank strips shared across the layout, preserving alignment and
// intentional overlaps. Keep a little space between neighboring plots.
function compactOffsets(intervals: { start: number; size: number }[]) {
  const sorted = intervals.map((interval, index) => ({ ...interval, index }))
    .sort((a, b) => a.start - b.start);
  let end = sorted[0].start;
  let removed = end - COMPOSITE_PADDING;
  const offsets: number[] = [];
  for (const { start, size, index } of sorted) {
    removed += Math.max(0, start - end - MAX_PLOT_GAP);
    offsets[index] = start - removed;
    end = Math.max(end, start + size);
  }
  return offsets;
}

export async function plotsBlob(stages: HTMLElement[]): Promise<Blob> {
  if (!stages.length) throw new Error("コピーするプロットを選択してください");
  if (stages.length === 1) return plotStageBlob(stages[0]);
  const board = stages[0].closest<HTMLElement>(".board");
  const zoom = board ? board.getBoundingClientRect().width / board.offsetWidth || 1 : 1;
  const bounds = stages.map((stage) => {
    const rect = stage.getBoundingClientRect();
    if (!rect.width || !rect.height) throw new Error("表示中のプロットを選択してください");
    return { left: rect.left / zoom, top: rect.top / zoom, width: stage.clientWidth, height: stage.clientHeight };
  });
  const images = await Promise.all(stages.map(async (stage, index) => {
    const context = await plotStageCanvas(stage);
    const crop = visibleBounds(context);
    const { left, top, width, height } = bounds[index];
    const ratioX = context.canvas.width / width;
    const ratioY = context.canvas.height / height;
    return {
      canvas: context.canvas, crop, ratioX, ratioY,
      left: left + crop.left / ratioX, top: top + crop.top / ratioY,
      width: crop.width / ratioX, height: crop.height / ratioY,
    };
  }));
  const xs = compactOffsets(images.map((image) => ({ start: image.left, size: image.width })));
  const ys = compactOffsets(images.map((image) => ({ start: image.top, size: image.height })));
  const ratio = Math.max(1, ...images.map((image) => Math.max(image.ratioX, image.ratioY)));
  const width = Math.ceil((Math.max(...images.map((image, i) => xs[i] + image.width)) + COMPOSITE_PADDING) * ratio);
  const height = Math.ceil((Math.max(...images.map((image, i) => ys[i] + image.height)) + COMPOSITE_PADDING) * ratio);
  if (width * height > 100_000_000) throw new Error("コピー範囲が大きすぎます。プロット数や配置間隔を減らしてください");
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("画像を作成できません");
  images.forEach((image, i) => {
    const { crop } = image;
    context.drawImage(image.canvas, crop.left, crop.top, crop.width, crop.height,
      Math.round(xs[i] * ratio), Math.round(ys[i] * ratio), image.width * ratio, image.height * ratio);
  });
  return pngBlob(canvas);
}

export async function copyPlotToClipboard(stage: HTMLElement | HTMLElement[]) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined")
    throw new Error("この環境では画像のクリップボードコピーに対応していません");
  // Submit during the click/keyboard gesture; Safari also accepts a promised PNG.
  await navigator.clipboard.write([new ClipboardItem({ "image/png": plotsBlob(Array.isArray(stage) ? stage : [stage]) })]);
}
