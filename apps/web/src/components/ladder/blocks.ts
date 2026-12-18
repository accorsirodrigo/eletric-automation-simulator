/**
 * Catálogo da paleta Ladder (contatos e blocos de saída) usado pelo editor.
 * Só descreve a interface; a semântica está no compilador (@quadrolab/plc).
 */
import type { LadderContact, LadderOutput } from '@quadrolab/core';
import type { PlcAddressSpace } from '@quadrolab/plc';

export type OutKind = LadderOutput['kind'];
export type ContactKind = LadderContact['kind'];

export const CONTACTS: { kind: ContactKind; symbol: string; label: string; help: string }[] = [
  { kind: 'no', symbol: '┤ ├', label: 'NA', help: 'Contato normalmente aberto: conduz com o bit em 1.' },
  { kind: 'nc', symbol: '┤/├', label: 'NF', help: 'Contato normalmente fechado: conduz com o bit em 0.' },
  { kind: 'p', symbol: '┤P├', label: 'Borda ↑', help: 'Conduz só na varredura em que o bit vai de 0 para 1.' },
  { kind: 'n', symbol: '┤N├', label: 'Borda ↓', help: 'Conduz só na varredura em que o bit vai de 1 para 0.' },
  { kind: 'compare', symbol: '┤≥├', label: 'Compara', help: 'Compara um valor numérico (AI, MW, MD, AQ, T.ET, C.CV) com constante ou outro valor.' },
];

export const BLOCKS: Record<OutKind, { symbol: string; label: string; help: string }> = {
  coil: { symbol: '( )', label: 'Bobina', help: 'Bit = condição da rede.' },
  set: { symbol: '(S)', label: 'Set', help: 'Liga o bit quando a rede é verdadeira (retém).' },
  reset: { symbol: '(R)', label: 'Reset', help: 'Desliga o bit quando a rede é verdadeira.' },
  ton: { symbol: 'TON', label: 'Retardo na energização', help: 'Q liga após PT com a rede verdadeira.' },
  tof: { symbol: 'TOF', label: 'Retardo na desenergização', help: 'Q desliga PT depois que a rede cai.' },
  tp: { symbol: 'TP', label: 'Pulso', help: 'Na borda de subida, Q fica ligado por PT (não redispara).' },
  ctu: { symbol: 'CTU', label: 'Contador crescente', help: 'Conta bordas da rede; Q = CV ≥ PV; R zera.' },
  ctd: { symbol: 'CTD', label: 'Contador decrescente', help: 'Desconta bordas da rede; Q = CV ≤ 0; LD carrega PV.' },
  ctud: { symbol: 'CTUD', label: 'Contador crescente/decrescente', help: 'Rede = CU; CD, R e LD por bits; Q (QU) = CV ≥ PV.' },
  move: { symbol: 'MOVE', label: 'Mover', help: 'Copia um valor para MW/MD/AQ com a rede verdadeira.' },
  add: { symbol: 'ADD', label: 'Somar', help: 'Destino = IN1 + IN2 (EN = rede).' },
  sub: { symbol: 'SUB', label: 'Subtrair', help: 'Destino = IN1 − IN2 (EN = rede).' },
  mul: { symbol: 'MUL', label: 'Multiplicar', help: 'Destino = IN1 × IN2 (EN = rede).' },
  div: { symbol: 'DIV', label: 'Dividir', help: 'Destino = IN1 ÷ IN2; divisão por zero não escreve.' },
  limit: { symbol: 'LIMIT', label: 'Limitar', help: 'Destino = IN limitado entre MN e MX.' },
  scale: { symbol: 'SCALE', label: 'Escalar', help: 'Conversão linear (ex.: 4–20 mA → 0–100 %).' },
  pid: { symbol: 'PID', label: 'Controle PID', help: 'Malha PID com limites, anti-windup, manual e ação direta/reversa.' },
};

export const BLOCK_GROUPS: { title: string; kinds: OutKind[] }[] = [
  { title: 'Bobinas', kinds: ['coil', 'set', 'reset'] },
  { title: 'Temporizadores', kinds: ['ton', 'tof', 'tp'] },
  { title: 'Contadores', kinds: ['ctu', 'ctd', 'ctud'] },
  { title: 'Dados', kinds: ['move', 'limit', 'scale'] },
  { title: 'Matemática', kinds: ['add', 'sub', 'mul', 'div'] },
  { title: 'Controle', kinds: ['pid'] },
];

/** Blocos disponíveis neste CLP (ex.: sem contadores no manifesto → sem CTU). */
export function blockAvailable(kind: OutKind, s: PlcAddressSpace): boolean {
  const numericOut = (s.words?.length ?? 0) + (s.reals?.length ?? 0) + (s.analogOut?.length ?? 0) > 0;
  switch (kind) {
    case 'ton':
    case 'tof':
    case 'tp':
      return s.timers.length > 0;
    case 'ctu':
    case 'ctd':
    case 'ctud':
      return (s.counters?.length ?? 0) > 0;
    case 'pid':
      return (s.pids?.length ?? 0) > 0 && numericOut;
    case 'coil':
    case 'set':
    case 'reset':
      return true;
    default:
      return numericOut;
  }
}

/** Valores numéricos legíveis (operandos). */
export function numericAddresses(s: PlcAddressSpace): string[] {
  return [
    ...s.analog,
    ...(s.words ?? []),
    ...(s.reals ?? []),
    ...(s.analogOut ?? []),
    ...s.timers.map((t) => `${t}.ET`),
    ...(s.counters ?? []).map((c) => `${c}.CV`),
    ...(s.pids ?? []).map((p) => `${p}.OUT`),
  ];
}

export const bitAddresses = (s: PlcAddressSpace) => [...s.inputs, ...s.outputs, ...s.memory, ...s.timers, ...(s.counters ?? [])];
export const writableBits = (s: PlcAddressSpace) => [...s.outputs, ...s.memory];
export const numericTargets = (s: PlcAddressSpace) => [...(s.words ?? []), ...(s.reals ?? []), ...(s.analogOut ?? [])];

/** Primeiro endereço ainda não usado como saída/instância (evita "usado em mais de um lugar"). */
function firstFree(list: string[], used: Set<string>): string {
  return list.find((a) => !used.has(a)) ?? list[0] ?? '';
}

export function defaultOutput(kind: OutKind, s: PlcAddressSpace, used: Set<string>, prev?: LadderOutput): LadderOutput {
  const target = prev && numericTargets(s).includes(prev.address) ? prev.address : firstFree(numericTargets(s), used);
  const num0 = numericAddresses(s)[0] ?? 0;
  switch (kind) {
    case 'coil':
    case 'set':
    case 'reset':
      return { kind, address: prev && writableBits(s).includes(prev.address) ? prev.address : firstFree(writableBits(s), used) };
    case 'ton':
    case 'tof':
    case 'tp':
      return { kind, address: prev && 'presetMs' in prev ? prev.address : firstFree(s.timers, used), presetMs: prev && 'presetMs' in prev ? (prev.presetMs ?? 1000) : 1000 };
    case 'ctu':
    case 'ctd':
    case 'ctud':
      return { kind, address: prev && 'preset' in prev ? prev.address : firstFree(s.counters ?? [], used), preset: prev && 'preset' in prev ? prev.preset : 10 };
    case 'move':
      return { kind, address: target, value: 0 };
    case 'add':
    case 'sub':
    case 'mul':
    case 'div':
      return prev && 'in1' in prev ? { ...prev, kind } : { kind, address: target, in1: num0, in2: 1 };
    case 'limit':
      return { kind, address: target, in: num0, min: 0, max: 100 };
    case 'scale': {
      const ai = s.analog[s.analog.length > 1 ? 1 : 0];
      return { kind, address: target, in: ai ?? num0, inMin: 4, inMax: 20, outMin: 0, outMax: 100 };
    }
    case 'pid':
      return {
        kind,
        address: firstFree(s.pids ?? [], used),
        output: firstFree(s.analogOut?.length ? s.analogOut : (s.words ?? []), used),
        sp: s.words?.[0] ?? 50,
        pv: s.analog[0] ?? num0,
        kp: 1,
        ti: 10,
        td: 0,
        sampleMs: 100,
        outMin: 0,
        outMax: 100,
      };
  }
}

/** Endereços já usados como saída/instância no programa (para sugerir o próximo livre). */
export function usedAddresses(outputs: LadderOutput[]): Set<string> {
  const used = new Set<string>();
  for (const o of outputs) {
    used.add(o.address);
    if (o.kind === 'pid') used.add(o.output);
  }
  return used;
}

/** Converte o texto de um campo de operando: número quando for número, senão endereço. */
export function parseOperand(text: string): number | string {
  const t = text.trim().toUpperCase();
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : t;
}
