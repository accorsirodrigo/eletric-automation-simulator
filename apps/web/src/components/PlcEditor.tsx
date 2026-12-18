import { useMemo, useState } from 'react';
import type { LadderRung, PlcProgram, PlcRuntimeBehavior } from '@quadrolab/core';
import { PlcCompileError, addressSpaceOf, compileProgram, ladderToSt, type CompileIssue, type PlcMemorySnapshot } from '@quadrolab/plc';
import { Modal } from './Modal';
import { PlcMonitor } from './Inspector';
import { LadderEditor } from './ladder/LadderEditor';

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
   Entradas I0.., saídas Q0.., memórias M0.., temporizadores T0.., contadores C0..
   Analógicas AI0 (V) e AI1 (mA). Blocos TON/TOF/TP, CTU/CTD/CTUD, R_TRIG/F_TRIG e PID:
   ver docs/PLC.md *)

// partida com selo: I0 = desliga (NF), I1 = liga (NA)
Q0 := (I1 OR Q0) AND I0;
`;

const range = (xs: string[] | undefined) => (xs?.length ? `${xs[0]}–${xs[xs.length - 1]}` : undefined);

function kicker(space: ReturnType<typeof addressSpaceOf>): string {
  return [
    `${space.inputs.length} DI · ${space.outputs.length} DO · ${space.analog.length} AI`,
    space.analogOut?.length ? `${space.analogOut.length} AQ` : undefined,
    range(space.memory),
    range(space.words),
    range(space.timers),
    range(space.counters),
    range(space.pids),
  ]
    .filter(Boolean)
    .join(' · ');
}

export function PlcEditor(p: Props) {
  const space = useMemo(() => addressSpaceOf(p.behavior), [p.behavior]);
  const [lang, setLang] = useState<'ladder' | 'st'>(p.program?.language ?? p.behavior.languages[0] ?? 'st');
  const [st, setSt] = useState(p.program?.language === 'st' ? p.program.source : ST_TEMPLATE);
  const [rungs, setRungs] = useState<LadderRung[]>(p.program?.language === 'ladder' ? structuredClone(p.program.rungs) : []);

  const program: PlcProgram = lang === 'st' ? { language: 'st', source: st } : { language: 'ladder', rungs };
  const issues = useMemo((): CompileIssue[] => {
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
      kicker={kicker(space)}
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
          {lang === 'st' ? <StEditor value={st} onChange={setSt} issues={issues} /> : <LadderEditor rungs={rungs} onChange={setRungs} space={space} issues={issues} mem={p.running ? p.mem : undefined} />}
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
