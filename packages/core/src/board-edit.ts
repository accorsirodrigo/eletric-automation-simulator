/**
 * Edição em grupo na bancada: copiar/colar componentes com os fios internos e mover vários
 * juntos. Funções puras sobre o projeto (sem DOM), testáveis em Node.
 */
import type { ComponentInstance, Project, Wire } from './types';

/** Conteúdo copiado: componentes e os fios que ligam apenas componentes copiados. */
export interface BoardClipboard {
  components: ComponentInstance[];
  wires: Wire[];
}

/** Copia os componentes indicados e os fios internos entre eles (cópia profunda). */
export function copyComponents(project: Project, componentIds: readonly string[]): BoardClipboard {
  const ids = new Set(componentIds);
  const components = project.components.filter((c) => ids.has(c.id)).map((c) => structuredClone(c));
  const wires = project.wires.filter((w) => ids.has(w.from.component) && ids.has(w.to.component)).map((w) => structuredClone(w));
  return { components, wires };
}

export interface PasteOptions {
  /** Prefixo da tag de um tipo (do manifesto), ex.: "K" para contator. */
  prefixOf(type: string): string | undefined;
  /** Gera um id novo de fio. */
  newWireId(): string;
  /** Deslocamento aplicado às posições e pontos de rota (mm). */
  offset: { dx: number; dy: number };
}

export interface PasteResult {
  components: ComponentInstance[];
  wires: Wire[];
  /** Tag antiga → tag nova. */
  idMap: Map<string, string>;
  /** Módulos de expansão colados sem a CPU: tag nova → CPU original (ficam soltos). */
  detached: Map<string, string>;
}

/**
 * Prepara a colagem: novas tags pela lógica de prefixo (K1 → próximo K livre), fios com
 * ids novos, posições deslocadas. Programas de CLP, estados iniciais, cores e rótulos vão
 * junto. `expansionOf` passa a apontar para a cópia da CPU quando ela também foi copiada;
 * senão o módulo fica solto (sem expansionOf/slot) e aparece em `detached`.
 * Não altera `project`: o chamador acrescenta o resultado.
 */
export function pasteComponents(project: Project, clip: BoardClipboard, opts: PasteOptions): PasteResult {
  const taken = new Set(project.components.map((c) => c.id));
  const idMap = new Map<string, string>();
  for (const c of clip.components) {
    const prefix = opts.prefixOf(c.type) ?? (c.id.replace(/\d+$/, '') || 'X');
    let n = 1;
    while (taken.has(`${prefix}${n}`)) n++;
    const id = `${prefix}${n}`;
    taken.add(id);
    idMap.set(c.id, id);
  }
  const { dx, dy } = opts.offset;
  const detached = new Map<string, string>();
  const components = clip.components.map((src) => {
    const c = structuredClone(src);
    c.id = idMap.get(src.id)!;
    if (c.position) c.position = { x: Math.max(0, c.position.x + dx), y: Math.max(0, c.position.y + dy) };
    if (c.expansionOf !== undefined) {
      const cpu = idMap.get(c.expansionOf);
      if (cpu) c.expansionOf = cpu;
      else {
        detached.set(c.id, c.expansionOf);
        delete c.expansionOf;
        delete c.slot;
      }
    }
    return c;
  });
  const wires = clip.wires
    .filter((w) => idMap.has(w.from.component) && idMap.has(w.to.component))
    .map((src) => {
      const w = structuredClone(src);
      w.id = opts.newWireId();
      w.from = { component: idMap.get(src.from.component)!, terminal: src.from.terminal };
      w.to = { component: idMap.get(src.to.component)!, terminal: src.to.terminal };
      if (w.points) w.points = w.points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
      return w;
    });
  return { components, wires, idMap, detached };
}

/**
 * Move componentes (mutando o rascunho do projeto) e desloca os pontos de rota dos fios cujas
 * duas pontas foram movidas, para o desenho acompanhar o grupo.
 */
export function moveComponents(draft: Project, moves: readonly { id: string; x: number; y: number }[]): void {
  const moved = new Map<string, { dx: number; dy: number }>();
  for (const m of moves) {
    const c = draft.components.find((x) => x.id === m.id);
    if (!c) continue;
    const old = c.position ?? { x: m.x, y: m.y };
    moved.set(m.id, { dx: m.x - old.x, dy: m.y - old.y });
    c.position = { x: m.x, y: m.y };
  }
  for (const w of draft.wires) {
    if (!w.points) continue;
    const a = moved.get(w.from.component);
    const b = moved.get(w.to.component);
    if (a && b && a.dx === b.dx && a.dy === b.dy) w.points = w.points.map((p) => ({ x: p.x + a.dx, y: p.y + a.dy }));
  }
}

/** Remove componentes e fios (e o que depende deles) do rascunho do projeto. */
export function removeFromProject(draft: Project, componentIds: readonly string[], wireIds: readonly string[] = []): void {
  const ids = new Set(componentIds);
  const wires = new Set(wireIds);
  draft.components = draft.components.filter((c) => !ids.has(c.id));
  draft.wires = draft.wires.filter((w) => !wires.has(w.id) && !ids.has(w.from.component) && !ids.has(w.to.component));
  if (draft.modbus) {
    draft.modbus.bindings = draft.modbus.bindings.filter((b) => !ids.has(b.ref.split('.')[0]!));
    if (draft.modbus.plcUnits) for (const id of ids) delete draft.modbus.plcUnits[id];
  }
  // módulos de uma CPU removida ficam soltos
  for (const c of draft.components) {
    if (c.expansionOf && ids.has(c.expansionOf)) {
      delete c.expansionOf;
      delete c.slot;
    }
  }
}
