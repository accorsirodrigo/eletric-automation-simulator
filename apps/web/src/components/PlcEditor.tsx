import { useMemo, useState } from 'react';
import type { CompareOp, LadderContact, LadderRung, PlcProgram, PlcRuntimeBehavior } from '@quadrolab/core';
import { PlcCompileError, addressSpaceOf, compileProgram, type PlcAddressSpace, type PlcMemorySnapshot } from '@quadrolab/plc';
import { Modal } from './Modal';
import { PlcMonitor } from './Inspector';

interface Props {
  tag: string;
  behavior: PlcRuntimeBehavior;
  program?: PlcProgram;
  running: boolean;
  mem?: PlcMemorySnapshot;
  onApply(p: PlcProgram): void;
  onClose(): void;
}

const ST_TEMPLATE = `(* Structured Text — QuadroLab
   Entradas I0.., saídas Q0.., memórias M0.., temporizadores T0..
   Analógicas AI0 (V) e AI1 (mA). Ver docs/PLC.md *)

// partida com selo: I0 = desliga (NF), I1 = liga (NA)
Q0 := (I1 OR Q0) AND I0;
`;

export function PlcEditor(p: Props) {
  const space = useMemo(() => addressSpaceOf(p.behavior), [p.behavior]);
  const [lang, setLang] = useState<'ladder' | 'st'>(p.program?.language ?? p.behavior.languages[0] ?? 'st');
  const [st, setSt] = useState(p.program?.language === 'st' ? p.program.source : ST_TEMPLATE);
  const [rungs, setRungs] = useState<LadderRung[]>(p.program?.language === 'ladder' ? structuredClone(p.program.rungs) : []);

  const program: PlcProgram = lang === 'st' ? { language: 'st', source: st } : { language: 'ladder', rungs };
  const issues = useMemo(() => {
    try {
      compileProgram(program, space);
      return [];
    } catch (e) {
      return e instanceof PlcCompileError ? e.issues : [{ message: (e as Error).message }];
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, st, rungs, space]);

  return (
    <Modal
      wide
      title={`${p.tag} · Programa`}
      kicker={`${space.inputs.length} DI · ${space.outputs.length} DO · ${space.analog.length} AI · M0–M${space.memory.length - 1} · T0–T${space.timers.length - 1}`}
      onClose={p.onClose}
      footer={
        <>
          <span className={issues.length ? 'error' : 'ok'}>{issues.length ? `${issues.length} erro(s)` : '✓ compila sem erros'}</span>
          <span className="grow" />
          <button onClick={p.onClose}>Cancelar</button>
          <button className="primary" disabled={issues.length > 0} onClick={() => p.onApply(program)}>
            {p.running ? 'Aplicar (online)' : 'Salvar programa'}
          </button>
        </>
      }
    >
      <div className="tabs">
        {p.behavior.languages.map((l) => (
          <button key={l} className={lang === l ? 'active' : ''} onClick={() => setLang(l)}>
            {l === 'st' ? 'Structured Text' : 'Ladder'}
          </button>
        ))}
        <span className="grow" />
        {lang === 'st' && rungs.length > 0 && (
          <button className="ghost" onClick={() => setSt(ladderToSt(rungs))} title="Substitui o texto pelo equivalente do Ladder">
            Converter Ladder → ST
          </button>
        )}
      </div>

      <div className={`plc-editor ${p.running ? 'with-monitor' : ''}`}>
        <div className="plc-editor-main">
          {lang === 'st' ? <StEditor value={st} onChange={setSt} issues={issues} /> : <LadderEditor rungs={rungs} onChange={setRungs} space={space} issues={issues} />}
          {issues.length > 0 && (
            <ul className="compile-errors">
              {issues.map((i, k) => (
                <li key={k}>
                  {i.line !== undefined && <b>linha {i.line}: </b>}
                  {i.rung !== undefined && <b>rede {i.rung + 1}: </b>}
                  {i.message}
                </li>
              ))}
            </ul>
          )}
        </div>
        {p.running && (
          <aside className="plc-editor-side">
            <PlcMonitor mem={p.mem} />
          </aside>
        )}
      </div>
    </Modal>
  );
}

function StEditor({ value, onChange, issues }: { value: string; onChange(v: string): void; issues: { line?: number }[] }) {
  const lines = value.split('\n').length;
  const bad = new Set(issues.map((i) => i.line));
  return (
    <div className="st-editor">
      <div className="st-gutter" aria-hidden>
        {Array.from({ length: lines }, (_, i) => (
          <div key={i} className={bad.has(i + 1) ? 'bad' : ''}>{i + 1}</div>
        ))}
      </div>
      <textarea
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Tab') {
            e.preventDefault();
            const t = e.currentTarget;
            const s = t.selectionStart;
            onChange(value.slice(0, s) + '  ' + value.slice(t.selectionEnd));
            requestAnimationFrame(() => t.setSelectionRange(s + 2, s + 2));
          }
        }}
        onScroll={(e) => {
          const g = e.currentTarget.previousElementSibling as HTMLElement;
          g.scrollTop = e.currentTarget.scrollTop;
        }}
      />
    </div>
  );
}

const OPS: CompareOp[] = ['>=', '>', '<=', '<', '==', '<>'];

function LadderEditor({ rungs, onChange, space, issues }: { rungs: LadderRung[]; onChange(r: LadderRung[]): void; space: PlcAddressSpace; issues: { rung?: number }[] }) {
  const bits = [...space.inputs, ...space.outputs, ...space.memory, ...space.timers];
  const writable = [...space.outputs, ...space.memory];
  const mut = (fn: (r: LadderRung[]) => void) => {
    const next = structuredClone(rungs);
    fn(next);
    onChange(next);
  };
  const bad = new Set(issues.map((i) => i.rung));

  const contactEditor = (c: LadderContact, ri: number, bi: number, ci: number) => (
    <div key={ci} className={`ld-contact ${c.kind}`}>
      <select
        value={c.kind}
        onChange={(e) => mut((r) => {
          const k = e.target.value as LadderContact['kind'];
          r[ri]!.branches[bi]![ci] = k === 'compare'
            ? { kind: 'compare', address: space.analog[0] ?? 'AI0', op: '>=', value: 0 }
            : { kind: k, address: c.kind === 'compare' ? space.inputs[0] ?? 'I0' : c.address };
        })}
      >
        <option value="no">─| |─ NA</option>
        <option value="nc">─|/|─ NF</option>
        {space.analog.length > 0 && <option value="compare">Compara</option>}
      </select>
      <select value={c.address} onChange={(e) => mut((r) => { r[ri]!.branches[bi]![ci]!.address = e.target.value; })}>
        {(c.kind === 'compare' ? space.analog : bits).map((a) => <option key={a}>{a}</option>)}
      </select>
      {c.kind === 'compare' && (
        <>
          <select value={c.op} onChange={(e) => mut((r) => { (r[ri]!.branches[bi]![ci] as Extract<LadderContact, { kind: 'compare' }>).op = e.target.value as CompareOp; })}>
            {OPS.map((o) => <option key={o}>{o}</option>)}
          </select>
          <input type="number" step="0.1" value={c.value} onChange={(e) => mut((r) => { (r[ri]!.branches[bi]![ci] as Extract<LadderContact, { kind: 'compare' }>).value = Number(e.target.value); })} />
        </>
      )}
      <button className="icon-btn small" title="Remover contato" onClick={() => mut((r) => { r[ri]!.branches[bi]!.splice(ci, 1); })}>×</button>
    </div>
  );

  return (
    <div className="ladder">
      {rungs.length === 0 && <p className="muted">Nenhuma rede. Adicione a primeira.</p>}
      {rungs.map((rung, ri) => (
        <div key={ri} className={`ld-rung ${bad.has(ri) ? 'bad' : ''}`}>
          <div className="ld-head">
            <b>Rede {ri + 1}</b>
            <input className="ld-comment" placeholder="comentário" value={rung.comment ?? ''} onChange={(e) => mut((r) => { r[ri]!.comment = e.target.value || undefined; })} />
            <button className="icon-btn small" title="Subir" disabled={ri === 0} onClick={() => mut((r) => { [r[ri - 1], r[ri]] = [r[ri]!, r[ri - 1]!]; })}>↑</button>
            <button className="icon-btn small" title="Descer" disabled={ri === rungs.length - 1} onClick={() => mut((r) => { [r[ri + 1], r[ri]] = [r[ri]!, r[ri + 1]!]; })}>↓</button>
            <button className="icon-btn small" title="Excluir rede" onClick={() => mut((r) => { r.splice(ri, 1); })}>🗑</button>
          </div>
          <div className="ld-body">
            <div className="ld-branches">
              {rung.branches.map((b, bi) => (
                <div key={bi} className="ld-branch">
                  <span className="ld-rail" />
                  {b.map((c, ci) => contactEditor(c, ri, bi, ci))}
                  <button className="ghost small" onClick={() => mut((r) => { r[ri]!.branches[bi]!.push({ kind: 'no', address: space.inputs[0] ?? 'I0' }); })}>+ contato</button>
                  {rung.branches.length > 1 && <button className="icon-btn small" title="Remover ramo" onClick={() => mut((r) => { r[ri]!.branches.splice(bi, 1); })}>×</button>}
                </div>
              ))}
              <button className="ghost small" onClick={() => mut((r) => { r[ri]!.branches.push([{ kind: 'no', address: space.inputs[0] ?? 'I0' }]); })}>+ ramo paralelo (OU)</button>
            </div>
            <div className="ld-output">
              <select
                value={rung.output.kind}
                onChange={(e) => mut((r) => {
                  const k = e.target.value as LadderRung['output']['kind'];
                  r[ri]!.output = k === 'ton' || k === 'tof' ? { kind: k, address: space.timers[0] ?? 'T0', presetMs: 1000 } : { kind: k, address: writable[0] ?? 'Q0' };
                })}
              >
                <option value="coil">─( )─ Bobina</option>
                <option value="set">─(S)─ Set</option>
                <option value="reset">─(R)─ Reset</option>
                <option value="ton">[TON]</option>
                <option value="tof">[TOF]</option>
              </select>
              <select value={rung.output.address} onChange={(e) => mut((r) => { r[ri]!.output.address = e.target.value; })}>
                {(rung.output.kind === 'ton' || rung.output.kind === 'tof' ? space.timers : writable).map((a) => <option key={a}>{a}</option>)}
              </select>
              {(rung.output.kind === 'ton' || rung.output.kind === 'tof') && (
                <label className="ld-preset">
                  <input type="number" min={0} step={100} value={rung.output.presetMs ?? 0} onChange={(e) => mut((r) => { r[ri]!.output.presetMs = Number(e.target.value); })} /> ms
                </label>
              )}
            </div>
          </div>
        </div>
      ))}
      <button onClick={() => onChange([...rungs, { branches: [[{ kind: 'no', address: space.inputs[0] ?? 'I0' }]], output: { kind: 'coil', address: space.outputs[0] ?? 'Q0' } }])}>
        + Rede
      </button>
    </div>
  );
}

/** Gera ST equivalente a um programa Ladder (mesma semântica rede a rede). */
export function ladderToSt(rungs: LadderRung[]): string {
  const tofs = rungs.filter((r) => r.output.kind === 'tof').map((r) => r.output.address);
  const contact = (c: LadderContact) =>
    c.kind === 'compare' ? `${c.address} ${c.op === '==' ? '=' : c.op} ${c.value}` : c.kind === 'nc' ? `NOT ${c.address}` : c.address;
  const expr = (r: LadderRung) => {
    const bs = r.branches.map((b) => b.map(contact).join(' AND '));
    return bs.length === 1 ? bs[0]! : bs.map((b) => (b.includes(' AND ') ? `(${b})` : b)).join(' OR ');
  };
  const lines: string[] = ['(* convertido do Ladder *)'];
  if (tofs.length) lines.push(`VAR ${tofs.map((t) => `${t} : TOF;`).join(' ')} END_VAR`);
  rungs.forEach((r, i) => {
    lines.push('', `// Rede ${i + 1}${r.comment ? ` — ${r.comment}` : ''}`);
    const e = expr(r);
    const o = r.output;
    if (o.kind === 'coil') lines.push(`${o.address} := ${e};`);
    else if (o.kind === 'set') lines.push(`IF ${e} THEN ${o.address} := TRUE; END_IF;`);
    else if (o.kind === 'reset') lines.push(`IF ${e} THEN ${o.address} := FALSE; END_IF;`);
    else lines.push(`${o.address}(IN := ${e}, PT := T#${o.presetMs ?? 0}ms);`);
  });
  return lines.join('\n') + '\n';
}
