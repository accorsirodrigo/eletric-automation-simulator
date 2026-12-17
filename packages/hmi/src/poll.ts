/** Agrupa as tags em poucas leituras Modbus (blocos contíguos por unit/tabela). */
import type { HmiTag, ModbusTable } from '@quadrolab/core';
import { isBitTable, tagWidth } from './tags';

export interface ReadBlock {
  unit: number;
  table: ModbusTable;
  address: number;
  quantity: number;
}

export interface ResolvedTag extends HmiTag {
  unit: number;
}

const MAX_REGS = 120;
const MAX_BITS = 1000;

export function tagKey(t: ResolvedTag): string {
  return `${t.unit}:${t.table}:${t.address}:${t.type}`;
}

/** Junta tags próximas (buraco até `maxGap`) num mesmo bloco, respeitando o limite do protocolo. */
export function planReads(tags: ResolvedTag[], maxGap = 8): ReadBlock[] {
  const sorted = [...tags].sort((a, b) => a.unit - b.unit || a.table.localeCompare(b.table) || a.address - b.address);
  const blocks: ReadBlock[] = [];
  for (const t of sorted) {
    const end = t.address + tagWidth(t);
    const last = blocks[blocks.length - 1];
    const limit = isBitTable(t.table) ? MAX_BITS : MAX_REGS;
    if (last && last.unit === t.unit && last.table === t.table && t.address <= last.address + last.quantity + maxGap && end - last.address <= limit) {
      last.quantity = Math.max(last.quantity, end - last.address);
    } else {
      blocks.push({ unit: t.unit, table: t.table, address: t.address, quantity: end - t.address });
    }
  }
  return blocks;
}

/** Recorta do bloco lido os dados de uma tag. */
export function sliceFor(block: ReadBlock, data: (boolean | number)[], tag: ResolvedTag): (boolean | number)[] | undefined {
  if (tag.unit !== block.unit || tag.table !== block.table) return undefined;
  const off = tag.address - block.address;
  if (off < 0 || off + tagWidth(tag) > block.quantity) return undefined;
  return data.slice(off, off + tagWidth(tag));
}
