import type { Gate, Project, Sample, Statistic } from "./types";
import { booleanConflict, gateAppliesToSample, gateScope, pathFor, populationPalette, uid } from "./model";

export function commonParent(gates: Gate[], selected: Gate[]) {
  const byId = new Map(gates.map(g => [g.id, g]));
  const paths = selected.map(g => {
    const ids = new Set<string>();
    let parent = g.parent;
    while (parent !== "root" && !ids.has(parent)) {
      ids.add(parent);
      parent = byId.get(parent)?.parent ?? "root";
    }
    return ids;
  });
  return [...(paths[0] ?? [])].find(id => paths.every(path => path.has(id))) ?? "root";
}

type Options = {
  project: Project;
  sample: Sample;
  selected: Set<string>;
  scope: "global" | "sample";
  edit?: Gate;
  preview: (gate: Gate) => Promise<Statistic>;
  commit: (gate: Gate) => void;
};

export function booleanDialog({ project, sample, selected, scope, edit, preview, commit }: Options) {
  // A formula may refer to another formula, but never to a downstream population.
  const blocked = new Set(edit ? [edit.id] : []);
  let prior = -1;
  while (prior !== blocked.size) {
    prior = blocked.size;
    for (const g of project.gates)
      if (blocked.has(g.parent) || g.logic?.terms.some(t => blocked.has(t.id))) blocked.add(g.id);
  }
  const available = project.gates.filter(g => gateAppliesToSample(g, sample.id) && !blocked.has(g.id));
  const inputs = available.filter(g => selected.has(g.id));
  const parent = edit?.parent ?? commonParent(available, inputs);
  const path = (g: Gate) => pathFor(project, g.id, sample.id).join(" / ");
  const dialog = document.createElement("dialog");
  dialog.className = "boolean-dialog";
  dialog.setAttribute("aria-label", "ブーリアンゲート");
  dialog.innerHTML = `<form>
    <div class="axis-dialog-heading"><h2>ブーリアンゲート</h2><button type="button" data-close aria-label="閉じる">×</button></div>
    <div class="boolean-options">
      <label>分画名<input name="name" placeholder="条件式を名前に使う"></label>
      <label>親分画<select name="parent"></select></label>
      <label>条件<select name="operator"><option value="and">AND · すべて満たす</option><option value="or">OR · いずれかを満たす</option></select></label>
      <label>適用範囲<select name="scope"><option value="global">全体適用</option><option value="sample">個別適用</option></select></label>
    </div>
    <p class="hint">親分画の中で条件を判定します。NOT を選ぶと、その分画に含まれない細胞が対象です。</p>
    <input type="search" name="search" aria-label="条件の分画を検索" placeholder="分画を検索">
    <div class="boolean-list"></div>
    <div class="boolean-preview" aria-live="polite"><strong></strong><div data-count></div></div>
    <div class="axis-dialog-actions"><button type="button" data-cancel>キャンセル</button><button type="submit" class="primary" disabled>${edit ? "条件を更新" : "ゲートを作成"}</button></div>
  </form>`;
  const form = dialog.querySelector("form")!;
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement;
  const list = form.querySelector<HTMLElement>(".boolean-list")!;
  const parentField = field("parent") as HTMLSelectElement;
  parentField.add(new Option("All events", "root"));
  for (const g of available) parentField.add(new Option(path(g), g.id));
  parentField.value = parent;
  parentField.disabled = !!edit;
  field("operator").value = edit?.logic?.operator ?? "and";
  field("scope").value = edit ? gateScope(edit) : scope;
  field("scope").disabled = !!edit;
  field("name").value = edit?.name ?? "";
  let initialFormula: string | undefined;
  const rows = available.map(g => {
    const row = document.createElement("div");
    row.innerHTML = `<label><input type="checkbox" data-term><span></span></label><small></small><label><input type="checkbox" data-not> NOT</label>`;
    const label = path(g);
    row.querySelector("span")!.textContent = label;
    row.querySelector("small")!.textContent = gateScope(g) === "global" ? "全体" : "個別";
    const term = row.querySelector<HTMLInputElement>("[data-term]")!;
    const not = row.querySelector<HTMLInputElement>("[data-not]")!;
    const saved = edit?.logic?.terms.find(t => t.id === g.id);
    term.checked = edit ? !!saved : selected.has(g.id);
    not.checked = saved?.not ?? false;
    not.oninput = () => { if (not.checked) term.checked = true; };
    term.oninput = () => { if (!term.checked) not.checked = false; };
    list.append(row);
    return { row, g, term, not, label };
  });
  if (!rows.length) list.textContent = "先に矩形などのゲートで分画を作成してください。";
  const expression = form.querySelector("strong")!;
  const count = form.querySelector<HTMLElement>("[data-count]")!;
  const submit = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
  const id = edit?.id ?? uid();
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ready: Gate | undefined;
  function update() {
    const n = ++generation;
    clearTimeout(timer);
    ready = undefined;
    submit.disabled = true;
    const chosen = rows.filter(r => r.term.checked);
    const operator = field("operator").value as "and" | "or";
    const parentId = parentField.value;
    const individual = available.some(g => g.id === parentId && gateScope(g) === "sample") ||
      chosen.some(r => gateScope(r.g) === "sample");
    if (!edit) {
      const target = field("scope") as HTMLSelectElement;
      target.options[0].disabled = individual;
      target.value = individual ? "sample" : scope;
    }
    const appliedScope = field("scope").value as "global" | "sample";
    const formula = chosen.map(({g,not}) => {
      const name = available.some(other => other.id !== g.id && other.name === g.name) ? path(g) : g.name;
      const label = g.type === "boolean" ? `(${name})` : name;
      return (not.checked ? "NOT " : "") + label;
    }).join(` ${operator.toUpperCase()} `);
    if (initialFormula === undefined) {
      initialFormula = formula;
      if (edit?.name === formula) field("name").value = "";
    }
    expression.textContent = formula || "条件を選択してください";
    count.textContent = sample.name;
    if (!chosen.length) return;
    const first = chosen[0].g;
    const candidate: Gate = {
      id, type:"boolean", sampleId:sample.id, parent:parentId, scope:appliedScope,
      color:populationPalette[project.gates.length % populationPalette.length],
      x:structuredClone(first.x), y:structuredClone(first.y), ...edit,
      name:field("name").value.trim() || formula,
      logic:{operator,terms:chosen.map(r => ({id:r.g.id,not:r.not.checked}))},
    };
    const others = project.gates.filter(g => g.id !== id);
    if (others.some(g => g.parent === parentId && g.name === candidate.name &&
        (appliedScope === "global" || gateAppliesToSample(g,sample.id)))) {
      count.textContent = "同じ親に同名の分画があります。別の分画名を入力してください。";
      return;
    }
    const error = booleanConflict([...others, candidate]);
    if (error) { count.textContent = error; return; }
    count.textContent = `${sample.name} · 計算中…`;
    timer = setTimeout(async () => {
      try {
        const stat = await preview(candidate);
        if (generation !== n) return;
        const percent = stat.percentParent == null ? "—" : stat.percentParent.toFixed(2)+"%";
        count.textContent = `${sample.name} · ${stat.count.toLocaleString()} events · 親分画の ${percent}${individual ? " · 個別分画を使用" : ""}`;
        ready = candidate;
        submit.disabled = false;
      } catch (error) {
        if (generation === n) count.textContent = String(error);
      }
    }, 180);
  }
  form.oninput = event => {
    if (event.target === field("search")) {
      const query = field("search").value.trim().toLowerCase();
      for (const {row,label} of rows) row.hidden = !label.toLowerCase().includes(query);
      return;
    }
    if (event.target === field("scope")) scope = field("scope").value as "global" | "sample";
    update();
  };
  const close = () => { ++generation; clearTimeout(timer); dialog.remove(); };
  form.onsubmit = event => {
    event.preventDefault();
    if (!ready) return;
    close();
    commit(ready);
  };
  dialog.oncancel = close;
  for (const button of dialog.querySelectorAll<HTMLButtonElement>("[data-close],[data-cancel]")) button.onclick = close;
  document.body.append(dialog);
  dialog.showModal();
  update();
}
