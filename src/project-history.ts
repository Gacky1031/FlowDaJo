import type { Project } from "./types";

export interface SourceFile { path: string; md5: string }
export interface SourceManifest { xml: SourceFile[]; fcs: SourceFile[] }
export interface ExperimentIdentity {
  xml: { path: string; md5?: string }[];
  hashes: string[];
}
export interface RecentAnalysis {
  path: string;
  name: string;
  savedAt: number;
  sampleCount: number;
  sampleId: string;
  sampleName: string;
  sheetId: string;
  sheetName: string;
  sheets: string[];
  sources: ExperimentIdentity[];
}
export function pathKey(path: string) {
  const normalized = path.replaceAll("\\", "/");
  return /^(?:[A-Za-z]:\/|\/\/)/.test(normalized) ? normalized.toLowerCase() : normalized;
}
export function identifyProject(project: Pick<Project, "divaMetadata" | "samples">): ExperimentIdentity {
  return {
    xml: (project.divaMetadata ?? []).map(x => ({ path: pathKey(x.sourcePath ?? x.file), md5: x.md5 })),
    hashes: [...new Set(project.samples.flatMap(s => s.md5 ? [s.md5] : []))],
  };
}
export function sameExperiment(a: ExperimentIdentity, b: ExperimentIdentity) {
  const hashes = new Set(a.hashes);
  const overlap = b.hashes.filter(hash => hashes.has(hash)).length;
  if (!overlap) return false;
  const subset = overlap === Math.min(hashes.size, b.hashes.length);
  if (!a.xml.length || !b.xml.length) return subset;
  return a.xml.some(left => b.xml.some(right => {
    const samePath = pathKey(left.path) === pathKey(right.path);
    const sameHash = !!left.md5 && left.md5 === right.md5;
    if (samePath) return sameHash || subset;
    if (left.md5 && right.md5) return sameHash && subset;
    return subset && pathKey(left.path).split("/").pop() === pathKey(right.path).split("/").pop();
  }));
}
/** Match exact paths first so a second, identically named tube is not swallowed. */
export function newSourceFiles(incoming: SourceFile[], existing: Project["samples"], allowMoved: boolean) {
  const key = (path: string, hash: string) => pathKey(path) + "|" + hash;
  const known = existing.flatMap(s => s.path && s.md5 ? [{ path: s.path, md5: s.md5 }] : []);
  const exact = new Set(known.map(s => key(s.path, s.md5)));
  const pending = incoming.filter(s => !exact.has(key(s.path, s.md5)));
  if (!allowMoved) return pending;
  const selected = new Set(incoming.map(s => key(s.path, s.md5)));
  const unmatched = known.filter(s => !selected.has(key(s.path, s.md5)));
  return pending.filter(s => {
    const index = unmatched.findIndex(old => s.md5 === old.md5 && pathKey(s.path).split("/").pop() === pathKey(old.path).split("/").pop());
    if (index < 0) return true;
    unmatched.splice(index, 1);
    return false;
  });
}
export function projectSources(p: Project) {
  return p.experimentSources?.length ? p.experimentSources : [identifyProject(p)];
}
export function trackSource(p: Project, identity: ExperimentIdentity) {
  if (!identity.hashes.length) return;
  const current = p.experimentSources ??= [];
  const previous = current.find(source => sameExperiment(source, identity));
  if (!previous) { current.push(identity); return; }
  previous.hashes = [...new Set([...previous.hashes, ...identity.hashes])];
  for (const entry of identity.xml) {
    const existing = previous.xml.find(x => pathKey(x.path) === pathKey(entry.path));
    if (!existing) previous.xml.push(entry);
    else if (entry.md5) existing.md5 = entry.md5;
  }
}
const storageKey = "flowdajo-project-history-v1";
export function recentAnalyses(): RecentAnalysis[] {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    return Array.isArray(rows) ? rows.filter(r => r && typeof r.path === "string" && Array.isArray(r.sheets) && Array.isArray(r.sources)) : [];
  } catch { return []; }
}
export function recordRecent(entry: RecentAnalysis) {
  const others = recentAnalyses().filter(r => pathKey(r.path) !== pathKey(entry.path));
  localStorage.setItem(storageKey, JSON.stringify([entry, ...others]));
}
export function describeAnalysis(project: Project, path: string, sampleId: string): RecentAnalysis {
  const ws = project.worksheets ?? [];
  return { path, name: project.name, savedAt: project.savedAt ?? 0, sampleCount: project.samples.length,
    sampleId, sampleName: project.samples.find(s => s.id === sampleId)?.name ?? "",
    sheetId: project.activeWorksheet ?? "", sheetName: ws.find(w => w.id === project.activeWorksheet)?.name ?? "",
    sheets: ws.map(w => (w.mode === "normal" ? "Normal" : "Global") + "「" + w.name + "」"),
    sources: projectSources(project) };
}
