import type { WorksheetPlot, PlotStyle, PlotMode } from "./types";
import { plotModes } from "./model";
import { titleModeControl } from "./card-title";
export function editPlotOptions(
  c: WorksheetPlot,
  apply: (value: Partial<PlotStyle & { mode: PlotMode }>) => void,
  targets: WorksheetPlot[] = [c],
  preview?: (plot: WorksheetPlot, stage: HTMLElement, valid: () => boolean) => Promise<void>,
) {
  const dialog = document.createElement("dialog");
  dialog.className = "axis-dialog plot-settings";
  dialog.setAttribute("aria-label", "プロット表示設定");
  dialog.innerHTML = `<form><div class="axis-dialog-heading"><h2>プロット表示設定</h2><button type="button" data-close aria-label="閉じる">×</button></div><label>表示形式<select name="mode">${plotModes.map((m) => `<option value="${m.value}">${m.label}</option>`).join("")}</select></label><fieldset><legend>ワークシート・PDFの表示</legend><label class="check"><input name="showGateNames" type="checkbox"> 分画名を表示</label><label class="check"><input name="showGatePercentages" type="checkbox"> 分画の割合を表示</label><label class="check"><input name="blackGateOutlines" type="checkbox"> ゲートの枠を黒で表示</label><label class="check"><input name="blackGateLabels" type="checkbox"> 分画名・割合を黒で表示</label><label>分画ラベルの文字サイズ (pt)<input name="gateLabelFontSizePt" type="number" min="6" max="24" step="0.25"></label><p class="hint">ワークシートとPDFに反映します。分画名・割合のラベルはドラッグで移動できます。</p><button type="button" data-reset-labels>分画ラベル位置を既定に戻す</button><label class="check"><input name="showXAxis" type="checkbox"> X軸を表示</label></fieldset><fieldset><legend>タイトル・目盛り</legend><label class="check"><input name="showPlotTitle" type="checkbox"> プロットのタイトルを表示</label>${titleModeControl(c.titleMode)}<label class="check"><input name="showXTitle" type="checkbox"> X軸のタイトルを表示</label><label class="check"><input name="showYTitle" type="checkbox"> Y軸のタイトルを表示</label><label class="check"><input name="showTicks" type="checkbox"> 軸の目盛り（Tick）を表示</label><p class="hint">タイトルの設定はワークシートとPDFに反映します。非表示にした軸タイトルのチャンネルは、右クリックメニューの「軸・表示分画を変更…」で変更できます。</p></fieldset><fieldset><legend>点と色</legend><div class="two"><label>点の大きさ (px)<input name="dotSize" type="number" min="0.5" max="8" step="0.1"></label><label>不透明度 (0–1)<input name="dotOpacity" type="number" min="0.05" max="1" step="0.05"></label></div><label>点の表示割合 (%)<input name="dotPercent" type="number" min="0" max="100" step="any" required></label><label class="check"><input type="checkbox" name="allDots"> 全イベントを100%の基準にする</label><p class="hint">通常は最大12,000点。全イベントでは描画・出力に時間がかかります。統計は常に全イベントで計算します。</p><label>点・ヒストグラムの色<input name="color" type="color"></label></fieldset><fieldset><legend>密度 / 等高線</legend><label class="check"><input name="smoothing" type="checkbox">平滑化する</label><label class="check"><input name="showOutliers" type="checkbox">最外等高線の外のイベントも点で表示</label><label>等高線の確率間隔<select name="contourPercent"><option value="5">5%</option><option value="10">10%</option><option value="20">20%</option></select></label><p class="hint">密度計算には表示範囲内の全イベントを使用します。点の描画は最大12,000イベントです。</p></fieldset><fieldset><legend>Histogram / CDF</legend><label class="check"><input name="histogramSmoothing" type="checkbox">ヒストグラムを平滑化する</label><div class="two"><label>ビン数<select name="bins"><option value="64">64</option><option value="128">128</option><option value="256">256</option><option value="512">512</option></select></label><label>ヒストグラム縦軸<select name="histogramNormalize"><option value="count">Count</option><option value="percent">% of events</option><option value="max">%max</option><option value="mode">Modal</option></select></label></div><p class="hint">%maxとModalは各曲線のピークを100に揃えます。平滑化は生の細胞数やゲート判定を変えません。CDFは累積割合（%）です。</p></fieldset><div class="axis-dialog-actions"><button type="button" data-default>既定値</button><span class="spacer"></span><button type="button" data-cancel>キャンセル</button><button type="submit" class="primary">表示設定を適用</button></div></form>`;
  const form = dialog.querySelector("form")!;
  const el = (key: string) => form.elements.namedItem(key) as HTMLInputElement;
  el("dotSize").placeholder = "既定";
  el("dotSize").title = "空欄にすると画面と書き出しの既定値を使います。";
  const [labels, axes, dots, contours, histogram] = Array.from(form.querySelectorAll("fieldset"));
  const layout = document.createElement("div");
  layout.className = "options-grid";
  labels.before(layout);
  const general = document.createElement("div");
  general.append(labels,axes);
  const specific = document.createElement("div");
  specific.append(dots,contours,histogram);
  specific.insertAdjacentHTML("beforeend", '<div class="settings-preview"><div class="plot-stage"></div><small>プレビュー</small></div>');
  layout.append(general,specific);
  const stage = specific.querySelector<HTMLElement>(".plot-stage")!;
  const note = specific.querySelector("small")!;
  const edited = new Set<string>();
  const multiple = targets.length > 1;
  if (multiple) {
    dialog.querySelector("h2")!.textContent = `${targets.length}プロットの表示設定`;
    const hint = document.createElement("p");
    hint.className = "hint";
    hint.textContent = "変更した項目だけを選択中の全プロットへ適用します。その他の設定・ラベル位置は各プロットで保持します。";
    dialog.querySelector(".axis-dialog-heading")!.after(hint);
  }
  const trackEdit = (event: Event) => {
    const input = event.target as HTMLInputElement;
    if (input.name) edited.add(input.name);
  };
  form.addEventListener("input", trackEdit);
  form.addEventListener("change", trackEdit);
  let resetLabelPositions = false;
  dialog.querySelector<HTMLElement>("[data-reset-labels]")!.onclick = (event) => {
    resetLabelPositions = true;
    (event.currentTarget as HTMLButtonElement).textContent = "適用時にラベル位置を戻します";
  };
  function fill(value: WorksheetPlot) {
    for (const [key, v] of Object.entries({
      mode: value.mode,
      titleMode: value.titleMode ?? "sample-population",
      dotSize: value.dotSize ?? "",
      dotOpacity: value.dotOpacity ?? 0.6,
      dotPercent: value.dotPercent ?? 100,
      color: value.color ?? "#146b8c",
      contourPercent: value.contourPercent ?? 10,
      bins: value.bins ?? (value.mode === "histogram" ? 256 : 128),
      histogramNormalize: value.histogramNormalize ?? "count",
      gateLabelFontSizePt: value.gateLabelFontSizePt ?? 8.25,
    }))
      el(key).value = String(v);
    el("allDots").checked = !!value.allDots;
    el("smoothing").checked = value.smoothing !== false;
    el("histogramSmoothing").checked = value.histogramSmoothing ?? value.mode === "histogram";
    el("showOutliers").checked = value.showOutliers !== false;
    el("showGateNames").checked = value.showGateNames !== false;
    el("showGatePercentages").checked = value.showGatePercentages !== false;
    el("blackGateOutlines").checked = value.blackGateOutlines === true;
    el("blackGateLabels").checked = value.blackGateLabels === true;
    el("showXAxis").checked = value.showXAxis !== false;
    el("showPlotTitle").checked = value.showPlotTitle !== false;
    el("showXTitle").checked = value.showXTitle !== false;
    el("showYTitle").checked = value.showYTitle !== false;
    el("showTicks").checked = value.showTicks !== false;
    form.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach((input) => { input.indeterminate = false; });
  }
  let revision = 0, timer: ReturnType<typeof setTimeout>;
  function refresh() {
    const mode = el("mode").value;
    const modes = multiple && !edited.has("mode") ? targets.map(t => t.mode) : [mode];
    const has = (...types: string[]) => modes.some(m => types.includes(m));
    const density = has("density", "contour", "zebra", "pseudocolor");
    dots.hidden = !has("scatter", "histogram", "cdf") && !density;
    dots.querySelector("legend")!.textContent = has("scatter") || density ? "点と色" : "色";
    for (const child of Array.from(dots.children)) {
      if (child.tagName !== "LEGEND" && !child.querySelector('[name="color"]'))
        (child as HTMLElement).hidden = !has("scatter") && !density;
    }
    contours.hidden = !density;
    histogram.hidden = !has("histogram", "cdf") && !density;
    histogram.querySelector("legend")!.textContent = has("histogram", "cdf") ? "Histogram / CDF" : "ビン数";
    el("histogramSmoothing").closest("label")!.hidden = !has("histogram");
    el("histogramNormalize").closest("label")!.hidden = !has("histogram");
    histogram.querySelector<HTMLElement>(".hint")!.hidden = !has("histogram", "cdf");
    const ticket = ++revision;
    clearTimeout(timer);
    if (!preview || !form.checkValidity()) return;
    note.textContent = "プレビューを更新中…";
    timer = setTimeout(async () => {
      const valid = () => dialog.open && ticket === revision;
      if (!valid()) return;
      try {
        await preview({...c, ...readOptions()}, stage, valid);
        if (valid()) note.textContent = "プレビュー · " + c.x.channel;
      } catch (error) {
        if (valid()) { stage.replaceChildren(); note.textContent = String(error); }
      }
    }, 220);
  }
  const close = () => {
    clearTimeout(timer);
    dialog.close();
    dialog.remove();
  };
  dialog.querySelector<HTMLElement>("[data-close]")!.onclick = close;
  dialog.querySelector<HTMLElement>("[data-cancel]")!.onclick = close;
  el("mode").onchange = () => {
    if (el("mode").value === "histogram" && c.mode !== "histogram") {
      if (c.bins === undefined) el("bins").value = "256";
      if (c.histogramSmoothing === undefined) el("histogramSmoothing").checked = true;
    }
  };
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    close();
  });
  dialog.querySelector<HTMLElement>("[data-default]")!.onclick = () => {
    fill({
      ...c,
      dotSize: undefined,
      dotOpacity: 0.6,
      dotPercent: 100,
      allDots: false,
      color: "#146b8c",
      smoothing: true,
      histogramSmoothing: true,
      showOutliers: true,
      showGateNames: true,
      showGatePercentages: true,
      blackGateOutlines: false,
      blackGateLabels: false,
      gateLabelFontSizePt: 8.25,
      showXAxis: true,
      showPlotTitle: true,
      titleMode: "sample-population",
      showXTitle: true,
      showYTitle: true,
      showTicks: true,
      contourPercent: 10,
      bins: c.mode === "histogram" ? 256 : 128,
      histogramNormalize: "count",
    });
    form.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input[name], select[name]").forEach((input) => edited.add(input.name));
  };
  function readOptions(): Partial<WorksheetPlot> {
    const dotSize = el("dotSize").value;
    const dotPercent = Number(el("dotPercent").value);
    const value: PlotStyle & { mode: PlotMode } = {
      mode: el("mode").value as PlotMode,
      dotSize: dotSize ? Number(dotSize) : undefined,
      dotOpacity: +el("dotOpacity").value,
      dotPercent: dotPercent === 100 ? undefined : dotPercent,
      allDots: el("allDots").checked || undefined,
      color: el("color").value,
      smoothing: el("smoothing").checked,
      histogramSmoothing: el("histogramSmoothing").checked,
      showOutliers: el("showOutliers").checked,
      showGateNames: el("showGateNames").checked,
      showGatePercentages: el("showGatePercentages").checked,
      blackGateOutlines: el("blackGateOutlines").checked,
      blackGateLabels: el("blackGateLabels").checked,
      gateLabelFontSizePt: +el("gateLabelFontSizePt").value,
      gateLabelPositions: resetLabelPositions ? {} : c.gateLabelPositions,
      showXAxis: el("showXAxis").checked,
      showPlotTitle: el("showPlotTitle").checked,
      titleMode: el("titleMode").value as PlotStyle["titleMode"],
      showXTitle: el("showXTitle").checked,
      showYTitle: el("showYTitle").checked,
      showTicks: el("showTicks").checked,
      contourPercent: +el("contourPercent").value,
      bins: +el("bins").value,
      histogramNormalize: el("histogramNormalize")
        .value as PlotStyle["histogramNormalize"],
    };
    const patch = multiple ? Object.fromEntries(Object.entries(value).filter(([key]) =>
      edited.has(key) || (key === "gateLabelPositions" && resetLabelPositions))) : value;
    return patch;
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const patch = readOptions();
    close();
    apply(patch);
  };
  fill(c);
  if (multiple) {
    if (targets.some((target) => (target.titleMode ?? "sample-population") !== (c.titleMode ?? "sample-population"))) {
      const titleMode = form.elements.namedItem("titleMode") as HTMLSelectElement;
      const mixed = new Option("複数の設定", "", true, true);
      mixed.disabled = true;
      titleMode.prepend(mixed);
    }
    form.querySelectorAll<HTMLInputElement>('input[type="checkbox"][name]').forEach((input) => {
      const key = input.name as keyof PlotStyle;
      input.indeterminate = targets.some((target) => target[key] !== c[key]);
    });
  }
  document.body.append(dialog);
  dialog.showModal();
  form.addEventListener("input", refresh);
  form.addEventListener("change", refresh);
  dialog.querySelector("[data-default]")!.addEventListener("click", refresh);
  dialog.querySelector("[data-reset-labels]")!.addEventListener("click", refresh);
  refresh();
}
