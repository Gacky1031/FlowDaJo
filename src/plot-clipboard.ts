const FONT = "Segoe UI, Arial, sans-serif";

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("ゲート表示を画像に変換できませんでした"));
    image.src = url;
  });
}

// Composes the on-screen plot (canvas, gate overlay and axis names) into one PNG.
export async function plotStageBlob(stage: HTMLElement): Promise<Blob> {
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
    const x = vertical ? 14 : (70 + w - 30) / 2;
    const y = vertical ? Number.parseFloat(label.style.top) || h / 2 : h - 12;
    if (label.classList.contains("axis-y")) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(text, 0, 0, label.clientWidth);
      ctx.restore();
    } else ctx.fillText(text, x, y, Math.max(1, w - 100));
  }

  return new Promise((resolve, reject) =>
    out.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("PNGを作成できません"))), "image/png"),
  );
}

export async function plotsBlob(stages: HTMLElement[]): Promise<Blob> {
  if (!stages.length) throw new Error("コピーするプロットを選択してください");
  if (stages.length === 1) return plotStageBlob(stages[0]);
  const bounds = stages.map((stage) => {
    const rect = stage.getBoundingClientRect();
    if (!rect.width || !rect.height) throw new Error("表示中のプロットを選択してください");
    const scale = rect.width / stage.clientWidth;
    return { left: rect.left / scale, top: rect.top / scale, width: stage.clientWidth, height: stage.clientHeight };
  });
  const left = Math.min(...bounds.map((box) => box.left));
  const top = Math.min(...bounds.map((box) => box.top));
  const width = Math.ceil(Math.max(...bounds.map((box) => box.left + box.width)) - left);
  const height = Math.ceil(Math.max(...bounds.map((box) => box.top + box.height)) - top);
  const ratio = Math.max(1, ...stages.map((stage) => stage.querySelector("canvas")!.width / stage.clientWidth));
  if (width * height * ratio * ratio > 100_000_000) throw new Error("コピー範囲が大きすぎます。プロット数や配置間隔を減らしてください");
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width * ratio);
  canvas.height = Math.ceil(height * ratio);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("画像を作成できません");
  const images = await Promise.all(stages.map(async (stage) => createImageBitmap(await plotStageBlob(stage))));
  try {
    images.forEach((bitmap, index) => {
      const box = bounds[index];
      context.drawImage(bitmap, (box.left - left) * ratio, (box.top - top) * ratio, box.width * ratio, box.height * ratio);
    });
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) =>
      blob ? resolve(blob) : reject(new Error("PNGを作成できません")), "image/png"));
  } finally { images.forEach((bitmap) => bitmap.close()); }
}

export async function copyPlotToClipboard(stage: HTMLElement | HTMLElement[]) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined")
    throw new Error("この環境では画像のクリップボードコピーに対応していません");
  // Submit during the click/keyboard gesture; Safari also accepts a promised PNG.
  await navigator.clipboard.write([new ClipboardItem({ "image/png": plotsBlob(Array.isArray(stage) ? stage : [stage]) })]);
}
