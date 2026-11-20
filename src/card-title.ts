import type { CardTitleMode } from "./types";

export function cardTitle(sample: string | undefined, population: string, mode?: CardTitleMode) {
  const prefix = mode === "population" || !sample ? "" : sample;
  return { sample: prefix, population, text: prefix ? `${prefix} · ${population}` : population };
}

export function populationTitle(paths: readonly string[][]): string {
  const first = paths[0] ?? [];
  let common = 0;
  while (common < first.length && paths.every((path) => path[common] === first[common])) common++;
  return first[common - 1] ?? "All events";
}

export function titleModeControl(mode?: CardTitleMode): string {
  return `<label>タイトルの内容<select name="titleMode">
    <option value="sample-population" ${mode !== "population" ? "selected" : ""}>サンプル名＋分画名</option>
    <option value="population" ${mode === "population" ? "selected" : ""}>分画名のみ</option>
  </select></label>`;
}
