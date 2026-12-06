import type { DivaCompensation, Gate, Project, Sample, Worksheet } from "./types";
import { pathKey } from "./project-history";

export interface DivaImport {
  samples: Sample[];
  warnings: string[];
  divaMetadata: Project["divaMetadata"];
  divaWorksheets?: Worksheet[];
  divaGates?: Gate[];
  divaCompensations?: DivaCompensation[];
  divaActiveWorksheet?: string | null;
}
function unique<T>(values: T[]) { return values.length === 1 ? values[0] : undefined; }

// DIVA IDs begin with the XML content hash, which also changes when a tube is added.
// Retain worksheet and gate references when their definitions can be matched unambiguously.
export function reconcileDivaRevision(project: Project, incoming: DivaImport) {
  for (const meta of incoming.divaMetadata ?? []) {
    if (!meta.md5 || !meta.sourcePath) continue;
    const previous = project.divaMetadata?.find(m => m.sourcePath && pathKey(m.sourcePath) === pathKey(meta.sourcePath!));
    if (!previous) continue;
    const legacyId = project.divaMetadata?.length === 1 ? unique([...new Set(
      [...(project.worksheets ?? []), ...project.gates].map(x => x.divaSourceId).filter((v): v is string => !!v))]) : undefined;
    const source = meta.md5.slice(0, 10);
    const stable = previous.stableId ?? previous.md5?.slice(0, 10) ?? legacyId;
    if (!stable || stable === source) continue;
    meta.stableId = stable;
    const aliases: Record<string, string> = meta.aliases = previous.md5 === meta.md5 ? { ...previous.aliases } : {};
    const link = (id: string, match?: { id: string }) => {
      if (match && match.id !== id) aliases[id] = match.id;
      return aliases[id] ?? id;
    };
    const gates = project.gates.filter(g => g.divaSourceId === stable);
    for (const g of incoming.divaGates ?? []) {
      if (g.divaSourceId !== source) continue;
      g.parent = aliases[g.parent] ?? g.parent;
      g.id = link(g.id, unique(gates.filter(old => old.parent === g.parent && old.divaTemplate === g.divaTemplate && old.name === g.name)));
      g.divaSourceId = stable;
    }
    for (const w of incoming.divaWorksheets ?? []) {
      if (w.divaSourceId !== source) continue;
      const old = unique((project.worksheets ?? []).filter(s => s.id.startsWith("diva-") && s.divaSourceId === stable && s.divaTemplate === w.divaTemplate));
      const sourceId = w.id;
      w.id = link(sourceId, old);
      w.divaSourceId = stable;
      if (incoming.divaActiveWorksheet === sourceId) incoming.divaActiveWorksheet = w.id;
      if (old) {
        const available = new Set(old.plots.filter(p => p.id.startsWith("diva-")));
        for (const p of w.plots) {
          const candidates = [...available].filter(q => q.mode === p.mode && JSON.stringify(q.population) === JSON.stringify(p.population) &&
            (q.importedAxes?.x ?? q.x).channel === p.x.channel && (q.importedAxes?.y ?? q.y).channel === p.y.channel);
          const match = [...available].find(q => q.id === aliases[p.id]) ?? unique(candidates) ??
            candidates.find(q => q.id.split("-").pop() === p.id.split("-").pop());
          p.id = link(p.id, match);
          if (match) available.delete(match);
        }
      }
    }
    for (const c of incoming.divaCompensations ?? []) {
      if (c.divaSourceId !== source) continue;
      c.id = link(c.id, unique((project.divaCompensations ?? []).filter(old => old.divaSourceId === stable && old.template === c.template)));
      c.divaSourceId = stable;
    }
  }
}
