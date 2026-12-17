/** Leitura/escrita de tags de IHM em registradores Modbus (com escala de engenharia). */
import type { HmiTag, ModbusTable } from '@quadrolab/core';
import { float32ToRegs, int16ToReg, regToInt16, regsToFloat32, uint32ToRegs, type WordOrder } from '@quadrolab/modbus';

export const isBitTable = (t: ModbusTable) => t === 'coil' || t === 'discrete-input';

/** Bits ou registradores ocupados pela tag. */
export function tagWidth(tag: HmiTag): number {
  return tag.type === 'float32' || tag.type === 'uint32' ? 2 : 1;
}

export function isWritable(tag: HmiTag): boolean {
  return tag.table === 'coil' || tag.table === 'holding-register';
}

function toEng(tag: HmiTag, raw: number): number {
  const s = tag.scale;
  if (!s || s.rawMax === s.rawMin) return raw;
  return s.engMin + ((raw - s.rawMin) * (s.engMax - s.engMin)) / (s.rawMax - s.rawMin);
}

function toRaw(tag: HmiTag, eng: number): number {
  const s = tag.scale;
  if (!s || s.engMax === s.engMin) return eng;
  return s.rawMin + ((eng - s.engMin) * (s.rawMax - s.rawMin)) / (s.engMax - s.engMin);
}

/** Converte os dados lidos (bits ou registradores, a partir do endereço da tag) em valor. */
export function decodeTag(tag: HmiTag, data: (boolean | number)[], order: WordOrder = 'ABCD'): boolean | number {
  if (isBitTable(tag.table)) return data[0] === true || data[0] === 1;
  const r = data.map(Number);
  let raw: number;
  switch (tag.type) {
    case 'bool':
      return r[0] !== 0;
    case 'int16':
      raw = regToInt16(r[0] ?? 0);
      break;
    case 'uint16':
      raw = (r[0] ?? 0) & 0xffff;
      break;
    case 'float32':
      raw = regsToFloat32(r[0] ?? 0, r[1] ?? 0, order);
      break;
    case 'uint32': {
      const [hi, lo] = order === 'ABCD' ? [r[0] ?? 0, r[1] ?? 0] : [r[1] ?? 0, r[0] ?? 0];
      raw = hi * 65536 + lo;
      break;
    }
  }
  return toEng(tag, raw);
}

export interface WriteRequest {
  fc: 5 | 6 | 16;
  address: number;
  values: (boolean | number)[];
}

/** Monta a escrita Modbus para um valor de engenharia (desfaz a escala). */
export function encodeWrite(tag: HmiTag, value: boolean | number, order: WordOrder = 'ABCD'): WriteRequest {
  if (tag.table === 'coil') return { fc: 5, address: tag.address, values: [value === true || value === 1] };
  if (tag.table !== 'holding-register') throw new Error(`${tag.table} é somente leitura`);
  const raw = typeof value === 'boolean' ? (value ? 1 : 0) : toRaw(tag, value);
  switch (tag.type) {
    case 'bool':
      return { fc: 6, address: tag.address, values: [raw ? 1 : 0] };
    case 'int16':
      return { fc: 6, address: tag.address, values: [int16ToReg(raw)] };
    case 'uint16':
      return { fc: 6, address: tag.address, values: [Math.max(0, Math.min(0xffff, Math.round(raw)))] };
    case 'float32':
      return { fc: 16, address: tag.address, values: float32ToRegs(raw, order) };
    case 'uint32':
      return { fc: 16, address: tag.address, values: uint32ToRegs(raw, order) };
  }
}

/** Texto para exibição. */
export function formatValue(v: boolean | number | undefined, decimals = 1): string {
  if (v === undefined) return '—';
  if (typeof v === 'boolean') return v ? 'LIGADO' : 'DESLIGADO';
  if (Number.isNaN(v)) return 'falha';
  return v.toLocaleString('pt-BR', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}
