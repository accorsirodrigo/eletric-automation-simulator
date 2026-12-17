/**
 * Janela de IHM (abre em #hmi). Lê as telas do projeto (salvo neste navegador), conversa com o CLP
 * por Modbus TCP via bridge e permite editar as telas visualmente.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { HmiConfig, HmiScreen, HmiTag, HmiWidget, HmiWidgetType, ModbusTable, Project } from '@quadrolab/core';
import { generateHmi, tagKey } from '@quadrolab/hmi';
import { buildModbusLayout, notation } from '@quadrolab/modbus';
import { registry } from '../catalog';
import { DEFAULT_BRIDGE_URL } from '../sim/useSimulation';
import { HmiWidgetView } from './HmiWidget';
import { resolveTag, useHmiLink } from './useHmiLink';

export const PROJECT_KEY = 'quadrolab:project:v1';
export const CHANNEL = 'quadrolab';
const W = 1024;
const H = 600;

export type ChannelMsg = { t: 'project'; project: Project } | { t: 'hmi'; hmi: HmiConfig } | { t: 'hello-hmi' };

function loadProject(): Project | undefined {
  try {
    const s = localStorage.getItem(PROJECT_KEY);
    return s ? (JSON.parse(s) as Project) : undefined;
  } catch {
    return undefined;
  }
}

const DEFAULTS: Record<HmiWidgetType, Partial<HmiWidget>> = {
  button: { w: 160, h: 72, label: 'Botão', tag: { table: 'coil', address: 100, type: 'bool' } },
  switch: { w: 180, h: 64, label: 'Chave', tag: { table: 'coil', address: 101, type: 'bool' } },
  lamp: { w: 160, h: 60, label: 'Sinaleiro', tag: { table: 'coil', address: 0, type: 'bool' }, color: '#22c55e' },
  value: { w: 220, h: 64, label: 'Valor', tag: { table: 'input-register', address: 100, type: 'float32' }, decimals: 2 },
  setpoint: { w: 300, h: 84, label: 'Setpoint', tag: { table: 'holding-register', address: 0, type: 'int16' }, decimals: 0 },
  bar: { w: 300, h: 48, label: 'Nível', tag: { table: 'input-register', address: 100, type: 'float32' }, min: 0, max: 10 },
  label: { w: 300, h: 44, label: 'Texto', text: 'Texto' },
  alarm: { w: 420, h: 56, label: 'Alarme', text: 'Alarme ativo', tag: { table: 'coil', address: 1, type: 'bool' }, color: '#ef4444' },
};
const TYPE_LABEL: Record<HmiWidgetType, string> = {
  button: 'Botão (pulso)',
  switch: 'Chave (liga/desliga)',
  lamp: 'Sinaleiro',
  value: 'Display numérico',
  setpoint: 'Setpoint',
  bar: 'Barra',
  label: 'Texto',
  alarm: 'Alarme',
};
const uid = () => Math.random().toString(36).slice(2, 9);

export function HmiApp() {
  const [project, setProject] = useState<Project | undefined>(loadProject);
  const [screenId, setScreenId] = useState<string>();
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [bridgeUrl] = useState(() => {
    try {
      return localStorage.getItem('quadrolab:bridge-url') || DEFAULT_BRIDGE_URL;
    } catch {
      return DEFAULT_BRIDGE_URL;
    }
  });
  const channel = useRef<BroadcastChannel>(undefined);

  // sincronização com a janela principal
  useEffect(() => {
    const ch = new BroadcastChannel(CHANNEL);
    channel.current = ch;
    ch.onmessage = (e: MessageEvent<ChannelMsg>) => {
      if (e.data.t === 'project') setProject(e.data.project);
    };
    ch.postMessage({ t: 'hello-hmi' } satisfies ChannelMsg);
    const onStorage = (e: StorageEvent) => e.key === PROJECT_KEY && setProject(loadProject());
    window.addEventListener('storage', onStorage);
    return () => {
      ch.close();
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const hmi = project?.hmi;
  const screen = hmi?.screens.find((s) => s.id === screenId) ?? hmi?.screens[0];
  useEffect(() => {
    document.title = `IHM · ${project?.name ?? 'QuadroLab'}`;
  }, [project?.name]);

  const save = useCallback(
    (next: HmiConfig) => {
      setProject((p) => {
        if (!p) return p;
        const np = { ...p, hmi: next };
        try {
          localStorage.setItem(PROJECT_KEY, JSON.stringify(np));
        } catch {
          /* sem armazenamento */
        }
        return np;
      });
      channel.current?.postMessage({ t: 'hmi', hmi: next } satisfies ChannelMsg);
    },
    [],
  );

  const link = useHmiLink(bridgeUrl, hmi, editing ? undefined : screen, project?.name ?? '');

  const layout = useMemo(() => (project ? buildModbusLayout(project, registry) : undefined), [project]);

  const generate = () => {
    if (!layout) return;
    const g = generateHmi(layout);
    save(g);
    setScreenId(g.screens[0]?.id);
  };

  const updateScreen = (fn: (s: HmiScreen) => void) => {
    if (!hmi || !screen) return;
    const next = structuredClone(hmi);
    fn(next.screens.find((s) => s.id === screen.id)!);
    save(next);
  };

  /* ------------------------------ escala da tela ------------------------------ */
  const stageRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setScale(Math.min(r.width / W, r.height / H));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [hmi]);

  /* ------------------------------ arrastar (edição) ------------------------------ */
  const drag = useRef<{ id: string; dx: number; dy: number; mode: 'move' | 'resize' }>(undefined);
  const [dragPos, setDragPos] = useState<{ id: string; x: number; y: number; w: number; h: number }>();
  const toLogical = (e: React.PointerEvent) => {
    const r = stageRef.current!.querySelector('.hmi-canvas')!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  };
  const startDrag = (e: React.PointerEvent, w: HmiWidget, mode: 'move' | 'resize') => {
    if (!editing) return;
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    const p = toLogical(e);
    setSelected(w.id);
    drag.current = { id: w.id, dx: mode === 'move' ? p.x - w.x : p.x - (w.x + w.w), dy: mode === 'move' ? p.y - w.y : p.y - (w.y + w.h), mode };
    setDragPos({ id: w.id, x: w.x, y: w.y, w: w.w, h: w.h });
  };
  const moveDrag = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || !dragPos) return;
    const p = toLogical(e);
    const snap = (n: number) => Math.round(n / 8) * 8;
    if (d.mode === 'move') {
      setDragPos({ ...dragPos, x: clamp(snap(p.x - d.dx), 0, W - dragPos.w), y: clamp(snap(p.y - d.dy), 0, H - dragPos.h) });
    } else {
      setDragPos({ ...dragPos, w: clamp(snap(p.x - d.dx - dragPos.x), 40, W - dragPos.x), h: clamp(snap(p.y - d.dy - dragPos.y), 24, H - dragPos.y) });
    }
  };
  const endDrag = () => {
    const d = drag.current;
    drag.current = undefined;
    if (d && dragPos) {
      const pos = dragPos;
      updateScreen((s) => Object.assign(s.widgets.find((w) => w.id === pos.id)!, { x: pos.x, y: pos.y, w: pos.w, h: pos.h }));
    }
    setDragPos(undefined);
  };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!editing || !selected || (e.target as HTMLElement).closest('input, select, textarea')) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        updateScreen((s) => (s.widgets = s.widgets.filter((w) => w.id !== selected)));
        setSelected(undefined);
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  /* ------------------------------ render ------------------------------ */

  if (!project) {
    return (
      <div className="hmi-empty">
        <h1>IHM</h1>
        <p>Nenhum projeto salvo neste navegador. Abra o QuadroLab nesta mesma origem e crie ou abra um projeto.</p>
      </div>
    );
  }

  const sel = screen?.widgets.find((w) => w.id === selected);

  return (
    <div className={`hmi ${editing ? 'editing' : ''}`}>
      <header className="hmi-top">
        <span className="hmi-brand">IHM</span>
        <span className="hmi-project">{project.name}</span>
        <nav className="hmi-tabs">
          {hmi?.screens.map((s) => (
            <button key={s.id} className={s.id === screen?.id ? 'active' : ''} onClick={() => { setScreenId(s.id); setSelected(undefined); }}>
              {s.title}
            </button>
          ))}
        </nav>
        <span className="grow" />
        <span className={`hmi-link ${link.state}`} title={bridgeUrl}>
          <span className="dot" /> {link.state === 'online' ? `Modbus · unit ${hmi?.connection.unitId ?? '—'}${hmi?.connection.host ? ` · ${hmi.connection.host}:${hmi.connection.port ?? 502}` : ''}` : link.state === 'connecting' ? 'conectando…' : 'sem bridge'}
        </span>
        {hmi && (
          <button className={editing ? 'primary' : ''} onClick={() => { setEditing(!editing); setSelected(undefined); }}>
            {editing ? '✓ Concluir edição' : '✎ Editar telas'}
          </button>
        )}
      </header>

      {link.lastError && (
        <div className="hmi-error" onClick={link.clearError}>
          {link.lastError}
        </div>
      )}

      <div className="hmi-body">
        <main className="hmi-stage" ref={stageRef} onPointerMove={moveDrag} onPointerUp={endDrag}>
          {!hmi ? (
            <div className="hmi-empty">
              <h2>Este projeto ainda não tem telas de IHM</h2>
              <p>Gere um ponto de partida a partir do mapa Modbus do CLP e depois edite à vontade.</p>
              <button className="primary" disabled={!layout?.units.length} onClick={generate}>
                Gerar telas a partir do mapa Modbus
              </button>
              {!layout?.units.length && <p className="muted">O projeto não tem CLP nem mapa Modbus.</p>}
            </div>
          ) : (
            <div className="hmi-canvas" style={{ width: W, height: H, transform: `scale(${scale})` }} onPointerDown={() => editing && setSelected(undefined)}>
              {screen?.widgets.map((w) => {
                const pos = dragPos?.id === w.id ? { ...w, ...dragPos } : w;
                const tv = w.tag ? link.values[tagKey(resolveTag(w.tag, hmi))] : undefined;
                return (
                  <div
                    key={w.id}
                    className={`hmi-slot ${selected === w.id ? 'selected' : ''}`}
                    style={{ left: pos.x, top: pos.y, width: pos.w, height: pos.h }}
                    onPointerDown={(e) => startDrag(e, w, 'move')}
                  >
                    <HmiWidgetView w={w} v={tv} editing={editing} online={link.state === 'online'} onWrite={(val) => w.tag && link.write(w.tag, val)} />
                    {editing && selected === w.id && <span className="hmi-resize" onPointerDown={(e) => startDrag(e, w, 'resize')} />}
                  </div>
                );
              })}
            </div>
          )}
        </main>

        {editing && hmi && screen && (
          <aside className="hmi-side">
            <section>
              <h4>Adicionar</h4>
              <div className="hmi-palette">
                {(Object.keys(DEFAULTS) as HmiWidgetType[]).map((t) => (
                  <button
                    key={t}
                    onClick={() => {
                      const w = { id: uid(), type: t, x: 32, y: 72, w: 160, h: 60, label: '', ...structuredClone(DEFAULTS[t]) } as HmiWidget;
                      updateScreen((s) => s.widgets.push(w));
                      setSelected(w.id);
                    }}
                  >
                    {TYPE_LABEL[t]}
                  </button>
                ))}
              </div>
            </section>
            {sel ? (
              <WidgetProps key={sel.id} w={sel} layout={layout} onChange={(fn) => updateScreen((s) => fn(s.widgets.find((x) => x.id === sel.id)!))} onDelete={() => { updateScreen((s) => (s.widgets = s.widgets.filter((x) => x.id !== sel.id))); setSelected(undefined); }} />
            ) : (
              <ScreenProps
                hmi={hmi}
                screen={screen}
                onScreen={updateScreen}
                onSave={save}
                onSelectScreen={setScreenId}
                onRegenerate={() => confirmRegenerate() && generate()}
              />
            )}
          </aside>
        )}
      </div>
    </div>
  );
}

function confirmRegenerate() {
  try {
    return window.confirm('Substituir todas as telas pelas geradas a partir do mapa Modbus?');
  } catch {
    return true;
  }
}

function ScreenProps(p: { hmi: HmiConfig; screen: HmiScreen; onScreen(fn: (s: HmiScreen) => void): void; onSave(h: HmiConfig): void; onSelectScreen(id: string): void; onRegenerate(): void }) {
  const c = p.hmi.connection;
  const setConn = (patch: Partial<HmiConfig['connection']>) => p.onSave({ ...p.hmi, connection: { ...c, ...patch } });
  return (
    <>
      <section>
        <h4>Tela</h4>
        <label className="field">
          <span>Título</span>
          <input value={p.screen.title} onChange={(e) => p.onScreen((s) => (s.title = e.target.value))} />
        </label>
        <div className="row gap">
          <button
            onClick={() => {
              const s: HmiScreen = { id: uid(), title: `Tela ${p.hmi.screens.length + 1}`, widgets: [] };
              p.onSave({ ...p.hmi, screens: [...p.hmi.screens, s] });
              p.onSelectScreen(s.id);
            }}
          >
            + Nova tela
          </button>
          <button className="danger" disabled={p.hmi.screens.length < 2} onClick={() => p.onSave({ ...p.hmi, screens: p.hmi.screens.filter((s) => s.id !== p.screen.id) })}>
            Excluir tela
          </button>
        </div>
      </section>
      <section>
        <h4>Comunicação Modbus</h4>
        <label className="field">
          <span>Equipamento (vazio = CLP simulado no bridge)</span>
          <input placeholder="ex.: 192.168.0.10" value={c.host ?? ''} onChange={(e) => setConn({ host: e.target.value.trim() || undefined })} />
        </label>
        <div className="row gap">
          <label className="field">
            <span>Porta</span>
            <input type="number" placeholder="5020" value={c.port ?? ''} onChange={(e) => setConn({ port: e.target.value ? Number(e.target.value) : undefined })} />
          </label>
          <label className="field">
            <span>Unit ID</span>
            <input type="number" min={0} max={255} value={c.unitId} onChange={(e) => setConn({ unitId: Number(e.target.value) || 1 })} />
          </label>
          <label className="field">
            <span>Ciclo (ms)</span>
            <input type="number" min={50} step={50} value={c.pollMs ?? 200} onChange={(e) => setConn({ pollMs: Math.max(50, Number(e.target.value) || 200) })} />
          </label>
        </div>
        <label className="field">
          <span>Ordem das words (32 bits)</span>
          <select value={c.wordOrder ?? 'ABCD'} onChange={(e) => setConn({ wordOrder: e.target.value as 'ABCD' | 'CDAB' })}>
            <option value="ABCD">ABCD (padrão)</option>
            <option value="CDAB">CDAB</option>
          </select>
        </label>
      </section>
      <section>
        <button onClick={p.onRegenerate}>Regerar telas a partir do mapa Modbus</button>
        <p className="muted small">Selecione um elemento para editar. Arraste para mover; puxe o canto para redimensionar; Delete exclui.</p>
      </section>
    </>
  );
}

const TABLES: { value: ModbusTable; label: string }[] = [
  { value: 'coil', label: 'Coil (0x)' },
  { value: 'discrete-input', label: 'Discrete input (1x)' },
  { value: 'input-register', label: 'Input register (3x)' },
  { value: 'holding-register', label: 'Holding register (4x)' },
];

function WidgetProps({ w, layout, onChange, onDelete }: { w: HmiWidget; layout?: ReturnType<typeof buildModbusLayout>; onChange(fn: (w: HmiWidget) => void): void; onDelete(): void }) {
  const tag = w.tag;
  const setTag = (patch: Partial<HmiTag>) => onChange((x) => (x.tag = { ...(x.tag ?? { table: 'coil', address: 0, type: 'bool' }), ...patch }));
  const numeric = w.type === 'value' || w.type === 'setpoint' || w.type === 'bar';
  const known = layout?.entries.find((e) => tag && e.table === tag.table && e.address === tag.address && (tag.unit === undefined || tag.unit === e.unit));
  return (
    <section>
      <h4>{TYPE_LABEL[w.type]}</h4>
      <label className="field">
        <span>Rótulo</span>
        <input value={w.label} onChange={(e) => onChange((x) => (x.label = e.target.value))} />
      </label>
      {(w.type === 'label' || w.type === 'alarm') && (
        <label className="field">
          <span>{w.type === 'alarm' ? 'Mensagem do alarme' : 'Texto'}</span>
          <input value={w.text ?? ''} onChange={(e) => onChange((x) => (x.text = e.target.value))} />
        </label>
      )}
      {w.type !== 'label' && (
        <>
          <div className="row gap">
            <label className="field">
              <span>Tabela</span>
              <select value={tag?.table ?? 'coil'} onChange={(e) => setTag({ table: e.target.value as ModbusTable })}>
                {TABLES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Endereço</span>
              <input type="number" min={0} max={65535} value={tag?.address ?? 0} onChange={(e) => setTag({ address: Math.max(0, Number(e.target.value) || 0) })} />
            </label>
          </div>
          <div className="row gap">
            <label className="field">
              <span>Tipo</span>
              <select value={tag?.type ?? 'bool'} onChange={(e) => setTag({ type: e.target.value as HmiTag['type'] })}>
                {['bool', 'int16', 'uint16', 'float32', 'uint32'].map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>
            <label className="field">
              <span>Unit (vazio = padrão)</span>
              <input type="number" value={tag?.unit ?? ''} onChange={(e) => setTag({ unit: e.target.value ? Number(e.target.value) : undefined })} />
            </label>
          </div>
          <p className="muted small">
            {tag && `Notação ${notation(tag.table, tag.address)}`}
            {known ? ` · ${known.name} (${known.access === 'rw' ? 'L/E' : 'L'})` : tag ? ' · fora do mapa do projeto' : ''}
          </p>
        </>
      )}
      {numeric && (
        <>
          <div className="row gap">
            <label className="field">
              <span>Unidade</span>
              <input value={w.unit ?? ''} onChange={(e) => onChange((x) => (x.unit = e.target.value || undefined))} />
            </label>
            <label className="field">
              <span>Casas</span>
              <input type="number" min={0} max={4} value={w.decimals ?? 1} onChange={(e) => onChange((x) => (x.decimals = Number(e.target.value)))} />
            </label>
          </div>
          <div className="row gap">
            <label className="field">
              <span>Mín.</span>
              <input type="number" value={w.min ?? ''} onChange={(e) => onChange((x) => (x.min = e.target.value === '' ? undefined : Number(e.target.value)))} />
            </label>
            <label className="field">
              <span>Máx.</span>
              <input type="number" value={w.max ?? ''} onChange={(e) => onChange((x) => (x.max = e.target.value === '' ? undefined : Number(e.target.value)))} />
            </label>
          </div>
          <details className="field">
            <summary>Escala bruto → engenharia</summary>
            <div className="row gap">
              {(['rawMin', 'rawMax', 'engMin', 'engMax'] as const).map((k) => (
                <label key={k} className="field">
                  <span>{k}</span>
                  <input
                    type="number"
                    value={tag?.scale?.[k] ?? ''}
                    onChange={(e) => setTag({ scale: { rawMin: 0, rawMax: 27648, engMin: 0, engMax: 100, ...tag?.scale, [k]: Number(e.target.value) } })}
                  />
                </label>
              ))}
            </div>
            <button className="ghost small" onClick={() => setTag({ scale: undefined })}>Sem escala</button>
          </details>
        </>
      )}
      {w.type === 'alarm' && (
        <label className="field">
          <span>Ativo quando valor ≥ (tags numéricas)</span>
          <input type="number" value={w.threshold ?? ''} onChange={(e) => onChange((x) => (x.threshold = e.target.value === '' ? undefined : Number(e.target.value)))} />
        </label>
      )}
      {(w.type === 'lamp' || w.type === 'button' || w.type === 'switch' || w.type === 'alarm' || w.type === 'bar') && (
        <label className="field">
          <span>Cor</span>
          <input type="color" value={w.color ?? '#22c55e'} onChange={(e) => onChange((x) => (x.color = e.target.value))} />
        </label>
      )}
      <button className="danger" onClick={onDelete}>Excluir elemento</button>
    </section>
  );
}

function clamp(v: number, a: number, b: number) {
  return Math.max(a, Math.min(b, v));
}
