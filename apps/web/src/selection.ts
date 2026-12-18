/** Seleção da bancada: um componente, um fio ou um grupo (multi-seleção). */
export type Selection =
  | { kind: 'component'; id: string }
  | { kind: 'wire'; id: string }
  | { kind: 'multi'; components: string[]; wires: string[] }
  | undefined;

export type SelectionItem = { kind: 'component' | 'wire'; id: string };

export function selectedComponents(s: Selection): string[] {
  if (!s) return [];
  if (s.kind === 'component') return [s.id];
  if (s.kind === 'multi') return s.components;
  return [];
}

export function selectedWires(s: Selection): string[] {
  if (!s) return [];
  if (s.kind === 'wire') return [s.id];
  if (s.kind === 'multi') return s.wires;
  return [];
}

/** Monta a seleção mais simples para as listas (1 item vira seleção simples). */
export function makeSelection(components: readonly string[], wires: readonly string[]): Selection {
  const c = [...new Set(components)];
  const w = [...new Set(wires)];
  if (c.length === 0 && w.length === 0) return undefined;
  if (c.length === 1 && w.length === 0) return { kind: 'component', id: c[0]! };
  if (c.length === 0 && w.length === 1) return { kind: 'wire', id: w[0]! };
  return { kind: 'multi', components: c, wires: w };
}

export function isSelected(s: Selection, item: SelectionItem): boolean {
  return (item.kind === 'component' ? selectedComponents(s) : selectedWires(s)).includes(item.id);
}

/** Adiciona ou remove um item da seleção. */
export function toggleSelection(s: Selection, item: SelectionItem): Selection {
  const c = selectedComponents(s);
  const w = selectedWires(s);
  if (item.kind === 'component') return makeSelection(c.includes(item.id) ? c.filter((x) => x !== item.id) : [...c, item.id], w);
  return makeSelection(c, w.includes(item.id) ? w.filter((x) => x !== item.id) : [...w, item.id]);
}

/** União de duas seleções. */
export function unionSelection(a: Selection, b: Selection): Selection {
  return makeSelection([...selectedComponents(a), ...selectedComponents(b)], [...selectedWires(a), ...selectedWires(b)]);
}
