import { useEffect, useState } from 'react';
import { plcExpansionOf, plcRuntimeOf, type ComponentInstance, type PlcRuntimeBehavior, type PlcSystem, type PlcSystems, type Project, type WireRoute } from '@quadrolab/core';
import type { Fault, StateValue } from '@quadrolab/engine';
import type { PlcMemorySnapshot } from '@quadrolab/plc';
import { manifestOf, registry } from '../catalog';
import { WIRE_COLORS } from '../geometry';
import { makeSelection, type Selection } from '../selection';

interface Props {
  project: Project;
  selection: Selection;
  running: boolean;
  states: Record<string, Record<string, StateValue>>;
  plc?: Record<string, PlcMemorySnapshot>;
  plcSystems: PlcSystems;
  faults: Fault[];
  time?: number;
  update(fn: (p: Project) => void): void;
  onRename(from: string, to: string): string | undefined;
  onDelete(): void;
  onCopy(): void;
  /** Ausente quando não há nada copiado. */
  onPaste?: () => void;
  onDuplicate(): void;
  onSelect(s: Selection): void;
  /** Preferência global de desenho dos fios. */
  wireStyle: WireRoute;
  onInfo(type: string, id?: string): void;
  onProgram(id: string): void;
  onControl(component: string, state: string, value: StateValue): void;
}

export function Inspector(p: Props) {
  const sel = p.selection;
  if (sel?.kind === 'wire') {
    const w = p.project.wires.find((x) => x.id === sel.id);
    if (!w) return <Overview {...p} />;
    return (
      <div className="inspector">
        <div className="kicker">Fio</div>
        <h3>
          {w.from.component}.{w.from.terminal} → {w.to.component}.{w.to.terminal}
        </h3>
        <label className="field">
          <span>Cor</span>
          <div className="swatches">
            {WIRE_COLORS.map((c) => (
              <button
                key={c.value}
                title={c.label}
                disabled={p.running}
                className={`swatch ${w.color === c.value ? 'active' : ''}`}
                style={{ background: c.value }}
                onClick={() => p.update((d) => { d.wires.find((x) => x.id === w.id)!.color = c.value; })}
              />
            ))}
          </div>
        </label>
        <label className="field">
          <span>Identificação</span>
          <input
            disabled={p.running}
            value={w.label ?? ''}
            placeholder="ex.: 24V, 0V, X1:3"
            onChange={(e) => p.update((d) => { d.wires.find((x) => x.id === w.id)!.label = e.target.value || undefined; })}
          />
        </label>
        <label className="field">
          <span>Desenho</span>
          <select
            disabled={p.running}
            value={w.route ?? ''}
            onChange={(e) => p.update((d) => {
              const x = d.wires.find((x) => x.id === w.id)!;
              const v = e.target.value as WireRoute | '';
              if (v) x.route = v;
              else delete x.route;
            })}
          >
            <option value="">Padrão ({p.wireStyle === 'ortho' ? 'ortogonal' : 'curvo'})</option>
            <option value="ortho">Ortogonal</option>
            <option value="curve">Curvo</option>
          </select>
        </label>
        {(w.route ?? p.wireStyle) === 'ortho' && (
          <div className="field">
            <span>Rota</span>
            <p className="muted small">
              {w.points ? 'Ajustada à mão.' : 'Automática.'} Arraste as alças do fio selecionado na placa para mover um trecho.
            </p>
            {w.points && (
              <button disabled={p.running} onClick={() => p.update((d) => { delete d.wires.find((x) => x.id === w.id)!.points; })}>
                Refazer rota automática
              </button>
            )}
          </div>
        )}
        <button className="danger" disabled={p.running} onClick={p.onDelete}>
          Excluir fio
        </button>
      </div>
    );
  }
  if (sel?.kind === 'multi') return <MultiPanel {...p} components={sel.components} wires={sel.wires} />;
  if (sel?.kind === 'component') {
    const c = p.project.components.find((x) => x.id === sel.id);
    if (!c) return <Overview {...p} />;
    return <ComponentPanel key={c.id} {...p} id={c.id} />;
  }
  return <Overview {...p} />;
}

function ComponentPanel(p: Props & { id: string }) {
  const c = p.project.components.find((x) => x.id === p.id)!;
  const m = manifestOf(c.type);
  const [tag, setTag] = useState(c.id);
  const [tagError, setTagError] = useState<string>();
  useEffect(() => setTag(c.id), [c.id]);
  const states = p.states[c.id] ?? {};
  const plcB = m.behaviors.find((b): b is PlcRuntimeBehavior => b.type === 'plc-runtime');
  const wires = p.project.wires.filter((w) => w.from.component === c.id || w.to.component === c.id).length;

  const commitTag = () => {
    if (tag === c.id) return;
    const err = p.onRename(c.id, tag.trim());
    setTagError(err);
    if (err) setTag(c.id);
  };

  return (
    <div className="inspector">
      <div className="kicker">{m.category}</div>
      <h3>{m.name}</h3>
      <div className="row gap">
        <button onClick={() => p.onInfo(c.type, c.id)}>ⓘ Ficha e bornes</button>
        {plcB && <button className="primary" onClick={() => p.onProgram(c.id)}>Programa</button>}
        {m.behaviors.some((b) => b.type === 'mcu') && <button className="primary" onClick={() => p.onProgram(c.id)}>Firmware · Serial</button>}
      </div>

      <label className="field">
        <span>Identificação (tag)</span>
        <input
          value={tag}
          disabled={p.running}
          onChange={(e) => setTag(e.target.value.replace(/\s+/g, '_'))}
          onBlur={commitTag}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
        {tagError && <small className="error">{tagError}</small>}
      </label>
      <label className="field">
        <span>Descrição</span>
        <input
          value={c.label ?? ''}
          placeholder={m.name}
          disabled={p.running}
          onChange={(e) => p.update((d) => { d.components.find((x) => x.id === c.id)!.label = e.target.value || undefined; })}
        />
      </label>

      {(m.states ?? []).length > 0 && (
        <div className="field">
          <span>{p.running ? 'Estados (ao vivo)' : 'Estados iniciais'}</span>
          <table className="states">
            <tbody>
              {(m.states ?? []).map((s) => {
                const v = states[s.id] ?? s.default;
                return (
                  <tr key={s.id}>
                    <td>{s.label ?? s.id}</td>
                    <td>
                      {s.control ? (
                        s.control.kind === 'slider' ? (
                          <input
                            type="number"
                            step={s.control.step ?? 1}
                            min={s.control.min}
                            max={s.control.max}
                            value={Number(v)}
                            onChange={(e) => p.onControl(c.id, s.id, Number(e.target.value))}
                          />
                        ) : s.control.kind === 'selector' ? (
                          <select value={Number(v)} onChange={(e) => p.onControl(c.id, s.id, Number(e.target.value))}>
                            {s.control.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                          </select>
                        ) : s.control.kind === 'toggle' ? (
                          <input type="checkbox" checked={v === true} onChange={(e) => p.onControl(c.id, s.id, e.target.checked)} />
                        ) : (
                          <span className="muted">{v ? 'pressionado' : 'solto'}</span>
                        )
                      ) : (
                        <span className={`badge ${p.running && v === true ? 'on' : ''}`}>{p.running ? fmt(v) : '—'}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {plcExpansionOf(registry, c.type) && <ModuleBus {...p} id={c.id} />}
      {plcB && <CpuModules system={p.plcSystems.systems.get(c.id)} max={plcB.expansion?.maxModules} />}
      {plcB && p.running && <PlcMonitor mem={p.plc?.[c.id]} />}

      <p className="muted small">
        {m.terminals.length} bornes · {wires} fio(s) · {m.id} v{m.version}
      </p>
      <div className="row gap">
        <button disabled={p.running} onClick={p.onCopy} title="Copiar (Ctrl+C)">Copiar</button>
        <button disabled={p.running} onClick={p.onDuplicate} title="Duplicar (Ctrl+D)">Duplicar</button>
        {p.onPaste && <button disabled={p.running} onClick={p.onPaste} title="Colar (Ctrl+V)">Colar</button>}
      </div>
      <button className="danger" disabled={p.running} onClick={p.onDelete}>
        Excluir componente
      </button>
    </div>
  );
}

export function PlcMonitor({ mem }: { mem?: PlcMemorySnapshot }) {
  if (!mem) return <p className="muted small">CLP sem alimentação ou em STOP.</p>;
  const groups = ['I', 'Q', 'M', 'T', 'C'].map((g) => Object.entries(mem.bits).filter(([k]) => k.startsWith(g))).filter((g) => g.length);
  return (
    <div className="field">
      <span>Memória do CLP · {mem.scans} ciclos</span>
      <div className="plc-monitor">
        {groups.map((g, i) => (
          <div key={i} className="plc-monitor-row">
            {g.map(([k, v]) => (
              <span key={k} className={`plc-bit ${v ? 'on' : ''}`}>{k}</span>
            ))}
          </div>
        ))}
        {Object.keys(mem.words ?? {}).length > 0 && (
          <div className="plc-words">
            {Object.entries(mem.words).map(([k, v]) => (
              <span key={k} className={`plc-word ${v !== 0 ? 'nz' : ''}`}>
                <b>{k}</b> {v}
              </span>
            ))}
          </div>
        )}
        {Object.keys(mem.reals ?? {}).length > 0 && (
          <div className="plc-words">
            {Object.entries(mem.reals!).map(([k, v]) => (
              <span key={k} className={`plc-word ${v !== 0 ? 'nz' : ''}`} title="REAL (float32)">
                <b>{k}</b> {fmtReal(v)}
              </span>
            ))}
          </div>
        )}
        {Object.keys(mem.aout ?? {}).length > 0 && (
          <div className="plc-monitor-row">
            {Object.entries(mem.aout).map(([k, v]) => (
              <span key={k} className="plc-ai">{k}: {v.toFixed(2)}</span>
            ))}
          </div>
        )}
        <div className="plc-monitor-row">
          {Object.entries(mem.analog).map(([k, v]) => (
            <span key={k} className={`plc-ai ${v == null ? 'bad' : ''}`}>{k}: {v == null ? 'inválido' : v.toFixed(2)}</span>
          ))}
        </div>
        {Object.entries(mem.timers).map(([k, t]) => (
          <div key={k} className="timer-bar">
            <span>{k} {t.kind.toUpperCase()}</span>
            <progress max={t.presetMs || 1} value={t.elapsedMs} />
            <span>{(t.elapsedMs / 1000).toFixed(1)}/{(t.presetMs / 1000).toFixed(1)} s</span>
          </div>
        ))}
        {Object.entries(mem.counters ?? {}).map(([k, c]) => (
          <div key={k} className="timer-bar counter-bar">
            <span>{k} {c.kind.toUpperCase()}</span>
            <progress max={Math.max(1, c.pv)} value={Math.max(0, Math.min(c.cv, c.pv))} />
            <span className={c.qu ? 'on' : ''}>CV {c.cv}/{c.pv}</span>
          </div>
        ))}
        {Object.entries(mem.pids ?? {}).map(([k, s]) => (
          <div key={k} className="pid-mon">
            <div className="pid-mon-head">
              <b>{k}</b>
              <span className={`badge ${s.enabled && !s.manual ? 'on' : ''}`}>{!s.enabled ? 'parado' : s.manual ? 'MANUAL' : 'AUTO'}</span>
              {s.fault && <span className="badge bad">PV inválido</span>}
            </div>
            <div className="pid-mon-vals">
              <span>SP {s.sp.toFixed(2)}</span>
              <span>PV {s.pv == null ? '—' : s.pv.toFixed(2)}</span>
              <span>Saída {s.out.toFixed(2)}</span>
            </div>
            <progress max={s.outMax - s.outMin || 1} value={s.out - s.outMin} />
            <div className="pid-mon-terms muted">P {s.p.toFixed(2)} · I {s.i.toFixed(2)} · D {s.d.toFixed(2)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Módulo de expansão: CPU onde está acoplado, slot e endereços globais de cada borne. */
function ModuleBus(p: Props & { id: string }) {
  const c = p.project.components.find((x) => x.id === p.id)!;
  const cpus = p.project.components.filter((x) => plcRuntimeOf(registry, x.type)?.expansion);
  const cpu = p.plcSystems.moduleOf.get(c.id);
  const info = cpu ? p.plcSystems.systems.get(cpu)?.modules.find((m) => m.id === c.id) : undefined;
  const set = (fn: (x: ComponentInstance) => void) => p.update((d) => fn(d.components.find((x) => x.id === c.id)!));
  return (
    <div className="field">
      <span>Barramento do CLP</span>
      <div className="row gap">
        <label className="field">
          <span>Acoplado a</span>
          <select
            value={c.expansionOf ?? ''}
            disabled={p.running}
            onChange={(e) =>
              set((x) => {
                if (e.target.value) x.expansionOf = e.target.value;
                else {
                  delete x.expansionOf;
                  delete x.slot;
                }
              })
            }
          >
            <option value="">— nenhum —</option>
            {cpus.map((x) => <option key={x.id} value={x.id}>{x.id}</option>)}
          </select>
        </label>
        {c.expansionOf && (
          <label className="field">
            <span>Slot</span>
            <input
              type="number"
              min={1}
              max={32}
              disabled={p.running}
              value={c.slot ?? info?.slot ?? ''}
              onChange={(e) => set((x) => { const n = Math.round(Number(e.target.value)); if (n >= 1) x.slot = n; else delete x.slot; })}
            />
          </label>
        )}
      </div>
      {!cpus.length && <small className="muted">Nenhum CLP do projeto aceita módulos de expansão.</small>}
      {info && (
        <table className="states">
          <tbody>
            {info.addresses.map((a) => (
              <tr key={a.local}><td>borne {a.local}</td><td>%{a.address}</td></tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function CpuModules({ system, max }: { system?: PlcSystem; max?: number }) {
  if (!max) return null;
  const range = (pre: string, list: { address: string }[]) => {
    const xs = list.map((x) => x.address).filter((a) => new RegExp(`^${pre}\\d+$`).test(a));
    return xs.length ? `${xs[0]}–${xs[xs.length - 1]}` : '—';
  };
  return (
    <div className="field">
      <span>Módulos de expansão ({system?.modules.length ?? 0}/{max})</span>
      {system?.modules.length ? (
        <table className="states">
          <tbody>
            {system.modules.map((m) => (
              <tr key={m.id}><td>slot {m.slot} · {m.id}</td><td>{m.addresses.length > 1 ? `${m.addresses[0]!.address} … ${m.addresses[m.addresses.length - 1]!.address}` : m.addresses[0]?.address}</td></tr>
            ))}
          </tbody>
        </table>
      ) : (
        <small className="muted">Adicione um módulo (DI, DO, AI, AQ) da biblioteca: ele acopla neste CLP.</small>
      )}
      {system && (
        <small className="muted">
          I {range('I', system.digitalInputs)} · Q {range('Q', system.digitalOutputs)} · AI {range('AI', system.analogInputs)}
          {system.analogOutputs.length ? ` · AQ ${range('AQ', system.analogOutputs)}` : ''}
        </small>
      )}
    </div>
  );
}

function MultiPanel(p: Props & { components: string[]; wires: string[] }) {
  const { components, wires } = p;
  return (
    <div className="inspector">
      <div className="kicker">Seleção</div>
      <h3>
        {components.length} componente(s) · {wires.length} fio(s)
      </h3>
      {components.length > 0 && (
        <div className="chips">
          {components.map((id) => (
            <button key={id} className="chip" title="Selecionar só este" onClick={() => p.onSelect({ kind: 'component', id })}>
              {id}
            </button>
          ))}
        </div>
      )}
      <p className="muted small">
        Arraste um dos selecionados para mover o grupo. Copiar leva os fios entre os componentes copiados; ao colar, as tags são renumeradas.
      </p>
      <div className="row gap">
        <button disabled={p.running || !components.length} onClick={p.onCopy} title="Copiar (Ctrl+C)">Copiar</button>
        <button disabled={p.running || !components.length} onClick={p.onDuplicate} title="Duplicar (Ctrl+D)">Duplicar</button>
        {p.onPaste && <button disabled={p.running} onClick={p.onPaste} title="Colar (Ctrl+V)">Colar</button>}
      </div>
      {wires.length > 0 && components.length > 0 && (
        <button onClick={() => p.onSelect(makeSelection(components, []))}>Manter só os componentes</button>
      )}
      <button className="danger" disabled={p.running} onClick={p.onDelete}>
        Excluir selecionados
      </button>
    </div>
  );
}

function Overview(p: Props) {
  const b = p.project.board ?? { widthMm: 1300, heightMm: 820, rails: [] };
  return (
    <div className="inspector">
      <div className="kicker">Projeto</div>
      <label className="field">
        <span>Nome</span>
        <input value={p.project.name} disabled={p.running} onChange={(e) => p.update((d) => { d.name = e.target.value; })} />
      </label>
      <div className="row gap">
        <NumberField label="Largura da placa" value={b.widthMm} min={500} max={6000} disabled={p.running}
          onCommit={(v) => p.update((d) => { d.board = { ...b, widthMm: v }; })} />
        <NumberField label="Altura" value={b.heightMm} min={400} max={5000} disabled={p.running}
          onCommit={(v) => p.update((d) => { d.board = { ...b, heightMm: v }; })} />
      </div>
      <div className="row gap">
        <button disabled={p.running} onClick={() => p.update((d) => {
          const rails = [...(b.rails ?? [])];
          const lastY = rails.reduce((m, r) => Math.max(m, r.y), 0);
          rails.push({ id: `rail-${Date.now().toString(36)}`, x: 22, y: Math.min(lastY + 250, b.heightMm - 60), length: b.widthMm - 72, orientation: 'h' });
          d.board = { ...b, rails };
        })}>+ Trilho DIN</button>
        <button disabled={p.running || !(b.rails ?? []).length} onClick={() => p.update((d) => { d.board = { ...b, rails: (b.rails ?? []).slice(0, -1) }; })}>
          − Trilho
        </button>
        {p.onPaste && <button disabled={p.running} onClick={p.onPaste} title="Colar (Ctrl+V)">Colar</button>}
      </div>
      <p className="muted small">
        {p.project.components.length} componentes · {p.project.wires.length} fios · {(b.rails ?? []).length} trilhos
      </p>

      {p.running && (
        <div className="field">
          <span>Simulação · {((p.time ?? 0) / 1000).toFixed(1)} s</span>
          {p.faults.length === 0 ? (
            <p className="ok small">Sem falhas.</p>
          ) : (
            <ul className="faults">
              {p.faults.map((f, i) => <li key={i} className={f.kind}>{f.message}</li>)}
            </ul>
          )}
        </div>
      )}
      <div className="help small">
        <b>Como usar</b>
        <ul>
          <li>Adicione componentes pela biblioteca e arraste-os na placa.</li>
          <li>Para ligar: toque num borne e depois em outro.</li>
          <li>Selecione um fio ou componente para editar ou excluir (Delete).</li>
          <li>Vários de uma vez: Shift+arrastar no fundo marca uma área; Ctrl/Shift+clique soma ou remove. No celular, use ⬚ (modo seleção).</li>
          <li>Copiar/colar/duplicar: Ctrl+C, Ctrl+V, Ctrl+D ou os botões aqui. Tags novas são geradas e os fios entre os copiados vão junto.</li>
          <li>Fios curvos ou ortogonais: botão ∿/⌐ na placa. No fio ortogonal selecionado, arraste as alças para ajustar a rota.</li>
          <li>▶ Simular: segure os botões, mude chaves e sensores, veja os potenciais.</li>
          <li>Arraste o fundo para mover a vista; roda do mouse ou pinça para zoom.</li>
        </ul>
      </div>
    </div>
  );
}

function fmt(v: StateValue) {
  return typeof v === 'boolean' ? (v ? 'SIM' : 'não') : Number.isFinite(v) ? v.toFixed(2) : '—';
}

function NumberField(p: { label: string; value: number; min: number; max: number; disabled: boolean; onCommit(v: number): void }) {
  const [text, setText] = useState(String(p.value));
  useEffect(() => setText(String(p.value)), [p.value]);
  const commit = () => {
    const v = clampInt(text, p.min, p.max);
    setText(String(v));
    if (v !== p.value) p.onCommit(v);
  };
  return (
    <label className="field">
      <span>{p.label}</span>
      <input type="number" inputMode="numeric" value={text} disabled={p.disabled} onChange={(e) => setText(e.target.value)}
        onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
    </label>
  );
}

function clampInt(s: string, min: number, max: number) {
  const n = Math.round(Number(s));
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : min;
}

/** REAL com até 4 casas significativas após a vírgula, sem zeros à direita. */
function fmtReal(v: number): string {
  if (!Number.isFinite(v)) return String(v);
  if (Math.abs(v) >= 1e6 || (v !== 0 && Math.abs(v) < 1e-3)) return v.toExponential(3);
  return String(Number(v.toFixed(4)));
}
