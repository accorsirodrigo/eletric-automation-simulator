import type { LadderContact, LadderOperand, LadderOutput, LadderRung } from '@quadrolab/core';
import {
  AddressChecker,
  PlcCompileError,
  checkInstanceUniqueness,
  type BoolExpr,
  type CompileIssue,
  type CompiledProgram,
  type NumExpr,
  type NumTarget,
  type PlcAddressSpace,
  type Stmt,
} from './ir';

const NUMERIC_HINT = 'AIx, MWx, MDx, AQx, Tx.ET, Cx.CV, PIDx.OUT ou número';
const FALSE: BoolExpr = { k: 'lit', v: false };

/** Compila redes Ladder para IR. Lança PlcCompileError com todos os problemas encontrados. */
export function compileLadder(rungs: LadderRung[], space: PlcAddressSpace): CompiledProgram {
  const check = new AddressChecker(space);
  const issues: CompileIssue[] = [];
  const statements: Stmt[] = [];
  const instanceRung = new Map<string, number>();

  rungs.forEach((rung, r) => {
    const err = (message: string) => issues.push({ rung: r, message });
    if (!rung.branches?.length) err('rede sem contatos');
    const edges: Stmt[] = [];

    /** Operando numérico: constante ou endereço legível. */
    const operand = (v: LadderOperand | undefined, what: string): NumExpr => {
      if (typeof v === 'number') {
        if (Number.isFinite(v)) return { k: 'num', v };
        err(`${what}: número inválido`);
      } else if (typeof v === 'string' && v.trim() !== '') {
        const t = v.trim();
        if (/^-?\d+(\.\d+)?$/.test(t)) return { k: 'num', v: Number(t) };
        const n = check.numeric(t);
        if (n) return n;
        err(`${what}: "${t}" não é um valor numérico deste CLP (use ${NUMERIC_HINT})`);
      } else err(`${what}: informe um valor (${NUMERIC_HINT})`);
      return { k: 'num', v: 0 };
    };
    const constant = (v: number | undefined, what: string): number => {
      if (typeof v === 'number' && Number.isFinite(v)) return v;
      err(`${what}: informe um número`);
      return 0;
    };
    /** Bit opcional lido como contato NA (R, LD, CD, manual). */
    const optBit = (a: string | undefined, what: string): BoolExpr => {
      if (!a) return FALSE;
      if (!check.isBit(a)) {
        err(`${what}: bit "${a}" não existe neste CLP`);
        return FALSE;
      }
      return { k: 'bit', addr: a };
    };
    const target = (a: string, what: string): NumTarget => {
      const t = check.numTarget(a);
      if (!t) err(`${what}: destino "${a}" deve ser uma word MWx ou saída analógica AQx (ou REAL MDx)`);
      return t ?? { k: 'word', addr: a };
    };
    const assignTo = (t: NumTarget, e: NumExpr): Stmt => ({ k: t.k === 'aq' ? 'assignAq' : t.k === 'real' ? 'assignReal' : 'assignNum', addr: t.addr, e });

    const contact = (c: LadderContact, ci: string): BoolExpr | undefined => {
      if (c.kind === 'compare') {
        const a = check.numeric(c.address);
        if (!a) {
          err(`comparação exige valor numérico (${NUMERIC_HINT.replace(' ou número', '')}), recebeu "${c.address}"`);
          return undefined;
        }
        let b: NumExpr | undefined = { k: 'num', v: c.value };
        if (c.against) {
          b = check.numeric(c.against);
          if (!b) err(`comparação: "${c.against}" não é um valor numérico deste CLP`);
        } else if (!Number.isFinite(c.value)) err(`valor de comparação inválido em ${c.address}`);
        return b ? { k: 'cmp', op: c.op, a, b } : undefined;
      }
      if (!check.isBit(c.address)) {
        err(`endereço "${c.address}" não existe neste CLP (${check.describe()})`);
        return undefined;
      }
      const bit: BoolExpr = { k: 'bit', addr: c.address };
      if (c.kind === 'p' || c.kind === 'n') {
        const id = `rede${r + 1}.${ci}`;
        edges.push({ k: 'trig', id, dir: c.kind === 'p' ? 'rise' : 'fall', clk: bit });
        return { k: 'trigQ', id };
      }
      return c.kind === 'nc' ? { k: 'not', e: bit } : bit;
    };

    const branches: BoolExpr[] = [];
    (rung.branches ?? []).forEach((b, i) => {
      if (!b.length) return err(`ramo ${i + 1} vazio`);
      const es = b.map((c, k) => contact(c, `${i}.${k}`)).filter((x): x is BoolExpr => !!x);
      branches.push(es.length === 1 ? es[0]! : { k: 'and', es });
    });
    const cond: BoolExpr = branches.length === 1 ? branches[0]! : { k: 'or', es: branches };
    statements.push(...edges);
    const when = (body: Stmt[]): Stmt => ({ k: 'if', branches: [{ cond, body }], otherwise: [] });

    const o = rung.output as LadderOutput | undefined;
    if (!o) return err('rede sem saída');
    switch (o.kind) {
      case 'coil':
      case 'set':
      case 'reset':
        if (!check.isWritable(o.address)) err(`saída "${o.address}" não pode ser escrita (use Q ou M)`);
        statements.push({ k: o.kind === 'coil' ? 'assign' : o.kind, addr: o.address, e: cond });
        break;
      case 'ton':
      case 'tof':
      case 'tp': {
        if (!check.isTimer(o.address)) err(`"${o.address}" não é um temporizador`);
        const pt = operand(o.presetMs, `${o.kind.toUpperCase()} ${o.address}: tempo (presetMs)`);
        if (pt.k === 'num' && pt.v < 0) err(`${o.address}: tempo (presetMs) não pode ser negativo`);
        instanceRung.set(o.address, r);
        statements.push({ k: 'timer', kind: o.kind, addr: o.address, in: cond, pt });
        break;
      }
      case 'ctu':
      case 'ctd':
      case 'ctud': {
        const name = `${o.kind.toUpperCase()} ${o.address}`;
        if (!check.isCounter(o.address)) err(`"${o.address}" não é um contador (${space.counters?.length ? `use C0..C${space.counters.length - 1}` : 'este CLP não tem contadores'})`);
        const pv = operand(o.preset, `${name}: valor programado (preset)`);
        if (o.kind === 'ctu' && o.load) err(`${name}: CTU não tem entrada LD (use CTD ou CTUD)`);
        if (o.kind === 'ctd' && o.reset) err(`${name}: CTD não tem entrada R (use LD para recarregar)`);
        if (o.kind !== 'ctud' && o.down) err(`${name}: entrada de decremento só existe no CTUD`);
        instanceRung.set(o.address, r);
        statements.push({
          k: 'counter',
          kind: o.kind,
          addr: o.address,
          cu: o.kind === 'ctd' ? FALSE : cond,
          cd: o.kind === 'ctd' ? cond : optBit(o.down, `${name}: CD`),
          r: optBit(o.reset, `${name}: R`),
          ld: optBit(o.load, `${name}: LD`),
          pv,
        });
        break;
      }
      case 'move': {
        const t = target(o.address, 'MOVE');
        let src: NumExpr = { k: 'num', v: o.value ?? 0 };
        if (o.source) src = operand(o.source, 'MOVE: origem');
        else if (o.value === undefined || !Number.isFinite(o.value)) err('MOVE: informe source ou value');
        statements.push(when([assignTo(t, src)]));
        break;
      }
      case 'add':
      case 'sub':
      case 'mul':
      case 'div': {
        const name = o.kind.toUpperCase();
        const t = target(o.address, name);
        const a = operand(o.in1, `${name}: IN1`);
        const b = operand(o.in2, `${name}: IN2`);
        if (o.kind === 'div' && b.k === 'num' && b.v === 0) err('DIV: divisão por zero (IN2 = 0)');
        const op = ({ add: '+', sub: '-', mul: '*', div: '/' } as const)[o.kind];
        statements.push(when([assignTo(t, { k: 'bin', op, a, b })]));
        break;
      }
      case 'limit': {
        const t = target(o.address, 'LIMIT');
        const mn = operand(o.min, 'LIMIT: MN');
        const mx = operand(o.max, 'LIMIT: MX');
        if (mn.k === 'num' && mx.k === 'num' && mn.v > mx.v) err('LIMIT: MN maior que MX');
        statements.push(when([assignTo(t, { k: 'fn', fn: 'limit', args: [mn, operand(o.in, 'LIMIT: IN'), mx] })]));
        break;
      }
      case 'scale': {
        const t = target(o.address, 'SCALE');
        const x = operand(o.in, 'SCALE: IN');
        const inMin = constant(o.inMin, 'SCALE: inMin');
        const inMax = constant(o.inMax, 'SCALE: inMax');
        const outMin = constant(o.outMin, 'SCALE: outMin');
        const outMax = constant(o.outMax, 'SCALE: outMax');
        if (inMin === inMax) err('SCALE: inMin e inMax iguais (faixa de entrada vazia)');
        statements.push(when([assignTo(t, scaleExpr(x, inMin, inMax, outMin, outMax, o.clamp !== false))]));
        break;
      }
      case 'pid': {
        if (!check.isPid(o.address)) err(`"${o.address}" não é uma malha PID (${space.pids?.length ? `use PID0..PID${space.pids.length - 1}` : 'este CLP não tem PID'})`);
        const name = `PID ${o.address}`;
        const out = target(o.output, `${name}: saída`);
        const outMin = constant(o.outMin, `${name}: outMin`);
        const outMax = constant(o.outMax, `${name}: outMax`);
        if (outMin >= outMax) err(`${name}: outMin deve ser menor que outMax`);
        const sampleMs = o.sampleMs ?? 0;
        if (!Number.isFinite(sampleMs) || sampleMs < 0) err(`${name}: tempo de amostragem inválido`);
        const kp = operand(o.kp, `${name}: Kp`);
        const ti = operand(o.ti, `${name}: Ti`);
        const td = operand(o.td, `${name}: Td`);
        for (const [k, e] of [['Ti', ti], ['Td', td]] as const) if (e.k === 'num' && e.v < 0) err(`${name}: ${k} não pode ser negativo`);
        instanceRung.set(o.address, r);
        statements.push({
          k: 'pid',
          addr: o.address,
          en: cond,
          sp: operand(o.sp, `${name}: SP`),
          pv: operand(o.pv, `${name}: PV`),
          out,
          kp,
          ti,
          td,
          sampleMs,
          outMin,
          outMax,
          manual: optBit(o.manual, `${name}: manual`),
          manualValue: o.manualValue === undefined ? { k: 'num', v: outMin } : operand(o.manualValue, `${name}: valor manual`),
          invert: o.invert === true,
        });
        break;
      }
      default:
        err(`saída "${(o as { kind: string }).kind}" desconhecida`);
    }
  });

  checkInstanceUniqueness(statements, issues, (addr) => ({ rung: instanceRung.get(addr), message: '' }));
  if (issues.length) throw new PlcCompileError(issues);
  return { language: 'ladder', statements };
}

/** (x − inMin)·(outMax − outMin)/(inMax − inMin) + outMin, opcionalmente limitado à faixa de saída. */
export function scaleExpr(x: NumExpr, inMin: number, inMax: number, outMin: number, outMax: number, clamp: boolean): NumExpr {
  const k = inMax === inMin ? 0 : (outMax - outMin) / (inMax - inMin);
  const lin: NumExpr = { k: 'bin', op: '+', a: { k: 'bin', op: '*', a: { k: 'bin', op: '-', a: x, b: { k: 'num', v: inMin } }, b: { k: 'num', v: k } }, b: { k: 'num', v: outMin } };
  return clamp ? { k: 'fn', fn: 'limit', args: [{ k: 'num', v: Math.min(outMin, outMax) }, lin, { k: 'num', v: Math.max(outMin, outMax) }] } : lin;
}
