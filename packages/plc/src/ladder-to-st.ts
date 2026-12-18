import type { LadderContact, LadderOperand, LadderRung } from '@quadrolab/core';

/**
 * Gera Structured Text equivalente a um programa Ladder (mesma semântica rede a rede,
 * mesma IR ao compilar). Contatos de borda viram instâncias R_TRIG/F_TRIG declaradas em VAR.
 */
export function ladderToSt(rungs: LadderRung[]): string {
  const vars: string[] = [];
  const declared = new Set<string>();
  const declare = (name: string, type: string) => {
    if (declared.has(name)) return;
    declared.add(name);
    vars.push(`${name} : ${type};`);
  };
  const op = (v: LadderOperand | undefined) => (v === undefined ? '0' : typeof v === 'number' ? num(v) : v);
  const num = (v: number) => (v < 0 ? `(${v})` : String(v));
  const body: string[] = [];

  rungs.forEach((r, ri) => {
    const pre: string[] = [];
    const contact = (c: LadderContact, id: string) => {
      if (c.kind === 'compare') return `${c.address} ${c.op === '==' ? '=' : c.op} ${c.against ?? num(c.value)}`;
      if (c.kind === 'p' || c.kind === 'n') {
        const name = `${c.kind === 'p' ? 'P' : 'N'}_R${ri + 1}_${id}`;
        declare(name, c.kind === 'p' ? 'R_TRIG' : 'F_TRIG');
        pre.push(`${name}(CLK := ${c.address});`);
        return `${name}.Q`;
      }
      return c.kind === 'nc' ? `NOT ${c.address}` : c.address;
    };
    const bs = r.branches.map((b, bi) => b.map((c, ci) => contact(c, `${bi}_${ci}`)).join(' AND '));
    const e = bs.length === 1 ? bs[0]! : bs.map((b) => (b.includes(' AND ') ? `(${b})` : b)).join(' OR ');
    const when = (stmt: string) => `IF ${e} THEN ${stmt} END_IF;`;
    const o = r.output;
    body.push('', `// Rede ${ri + 1}${r.comment ? ` — ${r.comment}` : ''}`, ...pre);
    switch (o.kind) {
      case 'coil':
        body.push(`${o.address} := ${e};`);
        break;
      case 'set':
        body.push(when(`${o.address} := TRUE;`));
        break;
      case 'reset':
        body.push(when(`${o.address} := FALSE;`));
        break;
      case 'ton':
      case 'tof':
      case 'tp': {
        if (o.kind !== 'ton') declare(o.address, o.kind.toUpperCase());
        const pt = typeof o.presetMs === 'number' && Number.isInteger(o.presetMs) && o.presetMs >= 0 ? `T#${o.presetMs}ms` : op(o.presetMs);
        body.push(`${o.address}(IN := ${e}, PT := ${pt});`);
        break;
      }
      case 'ctu':
      case 'ctd':
      case 'ctud': {
        if (o.kind !== 'ctu') declare(o.address, o.kind.toUpperCase());
        const args = o.kind === 'ctd' ? [`CD := ${e}`] : [`CU := ${e}`];
        if (o.kind === 'ctud' && o.down) args.push(`CD := ${o.down}`);
        if (o.kind !== 'ctd' && o.reset) args.push(`R := ${o.reset}`);
        if (o.kind !== 'ctu' && o.load) args.push(`LD := ${o.load}`);
        args.push(`PV := ${op(o.preset)}`);
        body.push(`${o.address}(${args.join(', ')});`);
        break;
      }
      case 'move':
        body.push(when(`${o.address} := ${o.source ?? op(o.value)};`));
        break;
      case 'add':
      case 'sub':
      case 'mul':
      case 'div': {
        const sym = { add: '+', sub: '-', mul: '*', div: '/' }[o.kind];
        body.push(when(`${o.address} := ${op(o.in1)} ${sym} ${op(o.in2)};`));
        break;
      }
      case 'limit':
        body.push(when(`${o.address} := LIMIT(${op(o.min)}, ${op(o.in)}, ${op(o.max)});`));
        break;
      case 'scale': {
        const s = `SCALE(${op(o.in)}, ${num(o.inMin)}, ${num(o.inMax)}, ${num(o.outMin)}, ${num(o.outMax)})`;
        const lo = Math.min(o.outMin, o.outMax);
        const hi = Math.max(o.outMin, o.outMax);
        body.push(when(`${o.address} := ${o.clamp === false ? s : `LIMIT(${num(lo)}, ${s}, ${num(hi)})`};`));
        break;
      }
      case 'pid': {
        declare(o.address, 'PID');
        const args = [
          `EN := ${e}`, `SP := ${op(o.sp)}`, `PV := ${op(o.pv)}`, `KP := ${op(o.kp)}`, `TI := ${op(o.ti)}`, `TD := ${op(o.td)}`,
          `CYCLE := ${o.sampleMs ?? 0}`, `OUT_MIN := ${num(o.outMin)}`, `OUT_MAX := ${num(o.outMax)}`,
        ];
        if (o.manual) args.push(`MAN := ${o.manual}`, `MAN_VAL := ${op(o.manualValue ?? o.outMin)}`);
        if (o.invert) args.push('INVERT := TRUE');
        args.push(`OUT => ${o.output}`);
        body.push(`${o.address}(${args.join(',\n  ')});`);
        break;
      }
    }
  });
  const head = ['(* convertido do Ladder *)'];
  if (vars.length) head.push(`VAR ${vars.join(' ')} END_VAR`);
  return [...head, ...body].join('\n') + '\n';
}
