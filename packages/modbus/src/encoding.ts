/** Codificação de valores em registradores de 16 bits (padrões usuais de mercado). */

export type WordOrder = 'ABCD' | 'CDAB';

export function int16ToReg(v: number): number {
  const n = Math.max(-32768, Math.min(32767, Math.round(v)));
  return n & 0xffff;
}

export function regToInt16(r: number): number {
  return r & 0x8000 ? (r & 0xffff) - 0x10000 : r & 0xffff;
}

export function uint16(v: number): number {
  return Math.max(0, Math.min(0xffff, Math.round(v)));
}

/** float32 IEEE-754 em 2 registradores. ABCD = word alta primeiro (big-endian, Modicon/Schneider/Siemens). */
export function float32ToRegs(v: number, order: WordOrder): [number, number] {
  const dv = new DataView(new ArrayBuffer(4));
  dv.setFloat32(0, v, false);
  const hi = dv.getUint16(0, false);
  const lo = dv.getUint16(2, false);
  return order === 'ABCD' ? [hi, lo] : [lo, hi];
}

export function regsToFloat32(a: number, b: number, order: WordOrder): number {
  const [hi, lo] = order === 'ABCD' ? [a, b] : [b, a];
  const dv = new DataView(new ArrayBuffer(4));
  dv.setUint16(0, hi, false);
  dv.setUint16(2, lo, false);
  return dv.getFloat32(0, false);
}

export function uint32ToRegs(v: number, order: WordOrder): [number, number] {
  const n = Math.max(0, Math.min(0xffffffff, Math.round(v))) >>> 0;
  const hi = n >>> 16;
  const lo = n & 0xffff;
  return order === 'ABCD' ? [hi, lo] : [lo, hi];
}
