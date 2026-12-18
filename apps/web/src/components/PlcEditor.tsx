import { useMemo, useState, type CSSProperties } from 'react';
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
  /** 'window': página inteira (janela própria, rota #plc=<tag>); padrão: modal. */
  mode?: 'modal' | 'window';
  /** Abre o editor numa janela própria levando o rascunho atual (só no modal). */
  onPopout?(draft: PlcProgram): void;
  /** Rascunho inicial (ex.: trazido do modal); tem prioridade sobre `program`. */
  draft?: PlcProgram;
  /** Mensagem de estado no rodapé (ex.: resultado do Aplicar na janela própria). */
  status?: { text: string; kind: 'ok' | 'error' };
}

// preferências do editor, guardadas neste navegador
const PREF_MAX = 'quadrolab:plc-editor:max';
const PREF_ZOOM = 'quadrolab:plc-editor:zoom';
const ZOOMS = [0.85, 1, 1.15, 1.3, 1.5, 1.75];
const readPref = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const writePref = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* sem armazenamento */
  }
};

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
    range(space.reals),
    range(space.timers),
    range(space.counters),
    range(space.pids),
  ]
    .filter(Boolean)
    .join(' · ');
}

export function PlcEditor(p: Props) {
  const space = useMemo(() => addressSpaceOf(p.behavior), [p.behavior]);
  const initial = p.draft ?? p.program;
  const [lang, setLang] = useState<'ladder' | 'st'>(initial?.language ?? p.behavior.languages[0] ?? 'st');
  const [st, setSt] = useState(initial?.language === 'st' ? initial.source : ST_TEMPLATE);
  const [rungs, setRungs] = useState<LadderRung[]>(initial?.language === 'ladder' ? structuredClone(initial.rungs) : []);
  const [maximized, setMaximized] = useState(() => readPref(PREF_MAX) === '1');
  const [zoom, setZoom] = useState(() => {
    const z = Number(readPref(PREF_ZOOM));
    return ZOOMS.includes(z) ? z : 1;
  });
  const windowed = p.mode === 'window';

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

  const changeZoom = (dir: 1 | -1) => {
    const z = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(zoom) + dir))]!;
    setZoom(z);
    writePref(PREF_ZOOM, String(z));
  };
  const toggleMax = () => {
    setMaximized(!maximized);
    writePref(PREF_MAX, maximized ? '0' : '1');
  };

  const actions = (
    <>
      <div className="zoom-ctl" role="group" aria-label="Tamanho do texto">
        <button className="ghost" onClick={() => changeZoom(-1)} disabled={zoom === ZOOMS[0]} title="Diminuir o texto" aria-label="Diminuir o texto">A−</button>
        <span>{Math.round(zoom * 100)}%</span>
        <button className="ghost" onClick={() => changeZoom(1)} disabled={zoom === ZOOMS[ZOOMS.length - 1]} title="Aumentar o texto" aria-label="Aumentar o texto">A+</button>
      </div>
      {!windowed && (
        <button className="ghost desktop-only" onClick={toggleMax} title={maximized ? 'Restaurar o tamanho' : 'Maximizar (tela inteira)'} aria-pressed={maximized}>
          {maximized ? '⤡ Restaurar' : '⤢ Maximizar'}
        </button>
      )}
      {!windowed && p.onPopout && (
        <button className="ghost desktop-only" onClick={() => p.onPopout!(program)} title="Abrir o editor numa janela própria (o que você digitou vai junto)">
          ⧉ Nova janela
        </button>
      )}
    </>
  );

  const footer = (
    <>
      <span className={issues.length ? 'error' : 'ok'}>{issues.length ? `${issues.length} erro(s)` : '✓ compila sem erros'}</span>
      {p.status && <span className={`plc-status ${p.status.kind}`}>{p.status.text}</span>}
      <span className="grow" />
      <button onClick={p.onClose}>{windowed ? 'Fechar janela' : 'Cancelar'}</button>
      <button className="primary" disabled={issues.length > 0} onClick={() => p.onApply(program)}>
        {p.running ? 'Aplicar (online)' : 'Salvar programa'}
      </button>
    </>
  );

  const body = (
    <>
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

      <div className={`plc-editor ${p.running ? 'with-monitor' : ''}`} style={{ '--ed-zoom': zoom } as CSSProperties}>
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
    </>
  );

  if (windowed) {
    // janela própria: mesma estrutura do modal, ocupando a página
    return (
      <div className="modal plc-window" role="main" aria-label={`${p.tag} · Programa`}>
        <header>
          <div>
            <div className="kicker">{kicker(space)}</div>
            <h2>{p.tag} · Programa</h2>
          </div>
          <div className="modal-actions">{actions}</div>
        </header>
        <div className="modal-body">{body}</div>
        <footer>{footer}</footer>
      </div>
    );
  }

  return (
    <Modal wide maximized={maximized} title={`${p.tag} · Programa`} kicker={kicker(space)} onClose={p.onClose} actions={actions} footer={footer}>
      {body}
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
