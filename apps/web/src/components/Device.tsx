import type { AnalogMeterBehavior, ComponentInstance, CurrentSensorBehavior, ComponentManifest, McuBehavior, PlcExpansionBehavior, PlcRuntimeBehavior, ProcessBehavior, StateDef, ThreePhaseLoadBehavior, TimerBehavior } from '@quadrolab/core';
import type { McuStatus, StateValue } from '@quadrolab/engine';
import type { PlcMemorySnapshot } from '@quadrolab/plc';
import { manifestOf } from '../catalog';
import { HEADER_H, layoutOf, potentialColor } from '../geometry';

interface Props {
  instance: ComponentInstance;
  x: number;
  y: number;
  states: Record<string, StateValue>;
  potentials?: Record<string, string[]>;
  plc?: PlcMemorySnapshot;
  /** Microcontrolador: firmware, execução e pinos (frame atual). */
  mcu?: McuStatus;
  /** Módulo de expansão acoplado: CPU, slot e endereços globais. */
  bus?: DeviceBus;
  running: boolean;
  selected: boolean;
  fault: boolean;
  pending?: string;
  onTerminal(terminal: string): void;
  onControl(state: string, value: StateValue): void;
  onInfo(): void;
  onProgram(): void;
}

export interface DeviceBus {
  cpu: string;
  slot: number;
  /** Endereço local do manifesto → endereço global no programa. */
  addresses: Record<string, string>;
  mem?: PlcMemorySnapshot;
}

const stop = (e: React.PointerEvent | React.MouseEvent) => e.stopPropagation();

/** Desenha QUALQUER componente a partir do manifesto (bornes, estados controláveis, indicador). */
export function Device(p: Props) {
  const m = manifestOf(p.instance.type);
  const L = layoutOf(m);
  const hasTop = L.terminals.some((t) => t.side === 'top');
  const contentY = (hasTop ? 22 : 6) + HEADER_H - 6;
  const contentH = L.h - contentY - (L.terminals.some((t) => t.side === 'bottom') ? 22 : 8);
  const controls = (m.states ?? []).filter((s) => s.control);
  const plc = m.behaviors.find((b): b is PlcRuntimeBehavior => b.type === 'plc-runtime');
  const motor = m.behaviors.find((b): b is ThreePhaseLoadBehavior => b.type === 'three-phase-load');
  const expansion = m.behaviors.find((b): b is PlcExpansionBehavior => b.type === 'plc-expansion');
  const meter = m.behaviors.find((b): b is AnalogMeterBehavior => b.type === 'analog-meter');
  const timers = m.behaviors.filter((b): b is TimerBehavior => b.type === 'timer' && !!b.elapsed);
  const processes = m.behaviors.filter((b): b is ProcessBehavior => b.type === 'process');
  const mcu = m.behaviors.find((b): b is McuBehavior => b.type === 'mcu');
  const sensor = m.behaviors.find((b): b is CurrentSensorBehavior => b.type === 'current-sensor');
  // endereço global de cada borne de I/O do módulo (ex.: borne I0 do DI8 no slot 1 → I4)
  const globalOf = (terminal: string) => {
    if (!expansion || !p.bus) return undefined;
    const pt = [...(expansion.digitalInputs ?? []), ...(expansion.digitalOutputs ?? []), ...(expansion.analogInputs ?? []), ...(expansion.analogOutputs ?? [])].find((x) => x.terminal === terminal);
    return pt ? p.bus.addresses[pt.address] : undefined;
  };
  const indicator = m.appearance?.indicatorState;
  const lit = indicator ? p.states[indicator] === true && p.running : false;
  const accent = m.appearance?.bodyColor ?? '#64748b';

  return (
    <g
      transform={`translate(${p.x} ${p.y})`}
      data-device={p.instance.id}
      className={`device ${p.selected ? 'selected' : ''} ${p.fault && p.running ? 'fault' : ''} ${lit ? 'lit' : ''}`}
    >
      <rect className="device-body" width={L.w} height={L.h} rx={10} />
      <rect x={0} y={8} width={5} height={L.h - 16} rx={2} fill={accent} />
      {lit && <rect className="device-glow" width={L.w} height={L.h} rx={10} stroke={m.appearance?.indicatorColor ?? '#38c172'} />}

      <text x={14} y={(hasTop ? 22 : 6) + 16} className="device-tag">
        {p.instance.id}
      </text>
      <text x={14} y={(hasTop ? 22 : 6) + 29} className="device-name">
        {truncate(p.instance.label ?? m.name, Math.floor((L.w - 50) / 5.6))}
      </text>
      <g className="info-btn" transform={`translate(${L.w - 22} ${(hasTop ? 22 : 6) + 4})`} onPointerDown={stop} onClick={(e) => { stop(e); p.onInfo(); }}>
        <circle cx={8} cy={8} r={9} />
        <text x={8} y={12} textAnchor="middle">i</text>
      </g>

      {indicator && (
        <circle
          cx={L.w - 40}
          cy={(hasTop ? 22 : 6) + 13}
          r={6}
          className="indicator"
          fill={lit ? m.appearance?.indicatorColor ?? '#38c172' : '#273244'}
        />
      )}

      <foreignObject x={10} y={contentY} width={L.w - 20} height={Math.max(contentH, 24)}>
        <div className="device-content" onPointerDown={stop}>
          {mcu && <McuFace instance={p.instance} status={p.mcu} running={p.running} onOpen={p.onProgram} />}
          {plc && <PlcFace plc={plc} mem={p.plc} states={p.states} running={p.running} onProgram={p.onProgram} onControl={p.onControl} />}
          {expansion && <ModuleFace b={expansion} bus={p.bus} powered={p.running && p.states[expansion.poweredState] === true} />}
          {processes.map((b) => <ProcessFace key={b.state} m={m} b={b} states={p.states} running={p.running} />)}
          {sensor && <SensorFace value={p.running ? (p.states[sensor.state] as number) : undefined} />}
          {meter && <MeterFace b={meter} value={p.running ? (p.states[meter.state] as number) : undefined} />}
          {motor && <MotorFace running={p.running && p.states[motor.state] === true} reverse={motor.reverseState ? p.states[motor.reverseState] === true : false} />}
          {!plc && controls.map((s) => <Control key={s.id} def={s} value={p.states[s.id] ?? s.default} running={p.running} onChange={(v) => p.onControl(s.id, v)} named={controls.filter((c) => c.control?.kind === 'slider').length > 1} />)}
          {timers.map((b, i) => <TimerFace key={i} b={b} states={p.states} running={p.running} />)}
        </div>
      </foreignObject>

      {L.terminals.map((t) => {
        const k = `${p.instance.id}.${t.def.id}`;
        const color = p.running ? potentialColor(p.potentials?.[k]) : undefined;
        const ly = t.side === 'top' ? 15 : L.h - 7;
        return (
          <g
            key={t.def.id}
            className={`terminal ${p.pending === t.def.id ? 'pending' : ''}`}
            onPointerDown={stop}
            onClick={(e) => { stop(e); p.onTerminal(t.def.id); }}
          >
            <title>{`${p.instance.id}.${t.def.id}${globalOf(t.def.id) ? ` = %${globalOf(t.def.id)} no ${p.bus!.cpu}` : ''}${t.def.description ? ` — ${t.def.description}` : ''}`}</title>
            <circle cx={t.x} cy={t.y} r={15} className="terminal-hit" />
            <circle cx={t.x} cy={t.y} r={6} className="terminal-dot" fill={color ?? '#94a3b8'} />
            <text x={t.x} y={ly} textAnchor="middle" className="terminal-label">
              {globalOf(t.def.id) ?? t.def.label ?? t.def.id}
            </text>
          </g>
        );
      })}
    </g>
  );
}

/** Face genérica de microcontrolador (behavior mcu): firmware, execução e pinos em PWM. */
function McuFace({ instance, status, running, onOpen }: { instance: ComponentInstance; status?: McuStatus; running: boolean; onOpen(): void }) {
  const pwm = status ? Object.entries(status.pins).filter(([, s]) => s.drive === 'pwm') : [];
  const fw = instance.firmware?.name;
  return (
    <div className="mcu-face">
      <div className="mcu-face-row">
        <span className={`mcu-dot ${running && status?.running ? 'on' : ''}`} />
        <span className="mcu-face-fw" title={fw ?? 'Sem firmware'}>{fw ?? 'sem firmware'}</span>
        <button className="mcu-face-btn" onClick={onOpen} title="Firmware e monitor serial">
          Firmware · Serial
        </button>
      </div>
      {running && status?.error && <div className="mcu-face-err">firmware inválido</div>}
      {running && pwm.length > 0 && (
        <div className="mcu-face-pwm">
          {pwm.map(([t, s]) => (
            <span key={t} className="mcu-pwm-chip">{t} {Math.round(s.duty * 100)}%</span>
          ))}
        </div>
      )}
    </div>
  );
}

function Control({ def, value, running, onChange, named }: { def: StateDef; value: StateValue; running: boolean; onChange(v: StateValue): void; named?: boolean }) {
  const c = def.control!;
  if (c.kind === 'momentary') {
    const press = (v: boolean) => running && onChange(v);
    return (
      <button
        className={`ctl-momentary ${value ? 'pressed' : ''}`}
        disabled={!running}
        title={running ? 'Segure para pressionar' : 'Inicie a simulação para usar'}
        onPointerDown={(e) => { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ponteiro sintético */ } press(true); }}
        onPointerUp={() => press(false)}
        onPointerCancel={() => press(false)}
        onLostPointerCapture={() => value && press(false)}
        onContextMenu={(e) => e.preventDefault()}
      >
        {c.text ?? (value ? 'Pressionado' : 'Pressionar')}
      </button>
    );
  }
  if (c.kind === 'toggle') {
    return (
      <button className={`ctl-toggle ${value ? 'on' : ''}`} onClick={() => onChange(!value)}>
        <span className="knob" />
        <span className="ctl-label">{def.label ?? def.id}</span>
      </button>
    );
  }
  if (c.kind === 'selector') {
    return (
      <div className="ctl-selector">
        {(c.options ?? []).map((o) => (
          <button key={o.value} className={value === o.value ? 'active' : ''} onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    );
  }
  const n = Number(value);
  return (
    <label className="ctl-slider">
      <span className="ctl-value">
        {named && `${def.label ?? def.id}: `}
        {n.toFixed(1)} {c.unit}
      </span>
      <input type="range" min={c.min ?? 0} max={c.max ?? 100} step={c.step ?? 1} value={n} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function ModuleFace({ b, bus, powered }: { b: PlcExpansionBehavior; bus?: DeviceBus; powered: boolean }) {
  if (!bus) return <div className="module-face"><span className="module-bus bad">não acoplado</span></div>;
  const g = (local: string) => bus.addresses[local] ?? local;
  const bit = (local: string) => (powered && bus.mem?.bits[g(local)] ? 'on' : '');
  const fmt = (v: number | null | undefined, unit: string) => (v == null ? '—' : `${v.toFixed(1)} ${unit}`);
  return (
    <div className="module-face">
      <span className="module-bus">→ {bus.cpu} · slot {bus.slot}</span>
      <div className="plc-row">
        {(b.digitalInputs ?? []).map((x) => <span key={x.address} className={`plc-bit ${bit(x.address)}`}>{g(x.address)}</span>)}
        {(b.digitalOutputs ?? []).map((x) => <span key={x.address} className={`plc-bit out ${bit(x.address)}`}>{g(x.address)}</span>)}
      </div>
      {((b.analogInputs ?? []).length > 0 || (b.analogOutputs ?? []).length > 0) && (
        <div className="plc-row">
          {(b.analogInputs ?? []).map((x) => {
            const v = powered ? bus.mem?.analog[g(x.address)] : undefined;
            return <span key={x.address} className={`plc-ai ${v == null && powered ? 'bad' : ''}`}>{g(x.address)}: {fmt(v, x.unit)}</span>;
          })}
          {(b.analogOutputs ?? []).map((x) => {
            const v = powered ? bus.mem?.aout?.[g(x.address)] : undefined;
            return <span key={x.address} className="plc-ai">{g(x.address)}: {fmt(v == null ? v : Math.max(x.min, Math.min(x.max, v)), x.unit)}</span>;
          })}
        </div>
      )}
    </div>
  );
}

function MeterFace({ b, value }: { b: AnalogMeterBehavior; value?: number }) {
  const ok = value !== undefined && Number.isFinite(value);
  const pct = ok ? Math.max(0, Math.min(1, (value! - b.min) / (b.max - b.min))) : 0;
  return (
    <div className="meter-face">
      <div className={`meter-value ${value !== undefined && !ok ? 'bad' : ''}`}>
        {ok ? value!.toFixed(2) : '—'} <small>{b.unit}</small>
      </div>
      <div className="meter-track"><div className="meter-fill" style={{ width: `${pct * 100}%` }} /></div>
    </div>
  );
}

const UNIT_MS = { ms: 1, s: 1000, min: 60000 } as const;

/** Contagem de um behavior timer com `elapsed`: decorrido / ajuste e barra de progresso. */
function TimerFace({ b, states, running }: { b: TimerBehavior; states: Record<string, StateValue>; running: boolean }) {
  const preset = b.presetState !== undefined ? Number(states[b.presetState] ?? 0) * UNIT_MS[b.presetUnit ?? 's'] : b.presetMs ?? 0;
  const elapsed = running ? Number(states[b.elapsed!] ?? 0) : 0;
  const pct = preset > 0 ? Math.max(0, Math.min(1, elapsed / preset)) : 0;
  const s = (ms: number) => (ms / 1000).toFixed(1);
  const counting = elapsed > 0 && elapsed < preset;
  return (
    <div className={`timer-face ${counting ? 'counting' : ''}`} title="Tempo decorrido / tempo ajustado (tempo virtual da simulação)">
      <span className="timer-value">{s(elapsed)}/{s(preset)} s</span>
      <div className="meter-track"><div className="timer-fill" style={{ width: `${pct * 100}%` }} /></div>
    </div>
  );
}

/**
 * Face genérica de processo simulado: valor e barra da variável, marcas dos limiares
 * (behaviors threshold) e chips dos estados boolean calculados (bomba, chaves de nível...).
 */
function ProcessFace({ m, b, states, running }: { m: ComponentManifest; b: ProcessBehavior; states: Record<string, StateValue>; running: boolean }) {
  const raw = states[b.state];
  const v = typeof raw === 'number' ? raw : Number.NaN;
  const pct = Number.isFinite(v) ? Math.max(0, Math.min(1, (v - b.min) / (b.max - b.min))) : 0;
  const marks = m.behaviors.flatMap((x) => {
    if (x.type !== 'threshold' || x.input !== b.state) return [];
    const at = typeof x.at === 'number' ? x.at : Number(states[x.at]);
    const f = (at - b.min) / (b.max - b.min);
    return Number.isFinite(f) && f > 0 && f < 1 ? [{ id: x.state, f }] : [];
  });
  const chips = (m.states ?? []).filter((s) => s.type === 'boolean' && !s.control);
  const label = (s: StateDef) => (s.label ?? s.id).replace(/\s*\(.*\)$/, '');
  return (
    <div className="process-face">
      <div className="process-head">
        <span>{b.label ?? m.states?.find((s) => s.id === b.state)?.label ?? b.state}</span>
        <b>{Number.isFinite(v) ? v.toFixed(1) : '—'} <small>{b.unit}</small></b>
      </div>
      <div className="process-track" title={`${b.min}–${b.max} ${b.unit}`}>
        <div className={`process-fill ${running ? 'live' : ''}`} style={{ width: `${pct * 100}%` }} />
        {marks.map((k) => <span key={k.id} className="process-mark" style={{ left: `${k.f * 100}%` }} />)}
      </div>
      <div className="process-chips">
        {chips.map((s) => (
          <span key={s.id} className={`process-chip ${states[s.id] === true ? 'on' : ''}`} title={s.label ?? s.id}>{label(s)}</span>
        ))}
      </div>
    </div>
  );
}

function SensorFace({ value }: { value?: number }) {
  return (
    <div className="timer-face" title="Corrente declarada das cargas alimentadas por este componente">
      <span className="timer-value">Corrente: {value === undefined ? '—' : `${value.toFixed(1)} A`}</span>
    </div>
  );
}

function MotorFace({ running, reverse }: { running: boolean; reverse: boolean }) {
  return (
    <div className="motor-face">
      <span className={`motor-rotor ${running ? (reverse ? 'spin-rev' : 'spin') : ''}`}>✲</span>
      <span>{running ? (reverse ? 'Girando ↺ reverso' : 'Girando ↻') : 'Parado'}</span>
    </div>
  );
}

function PlcFace(p: {
  plc: PlcRuntimeBehavior;
  mem?: PlcMemorySnapshot;
  states: Record<string, StateValue>;
  running: boolean;
  onProgram(): void;
  onControl(s: string, v: StateValue): void;
}) {
  const powered = p.running && p.states[p.plc.poweredState] === true;
  const run = p.states[p.plc.runState] === true;
  const bit = (a: string) => (powered && p.mem?.bits[a] ? 'on' : '');
  return (
    <div className="plc-face">
      <div className="plc-row">
        <span className={`plc-led ${powered ? 'pwr' : ''}`}>PWR</span>
        <button className={`plc-run ${run ? 'on' : ''}`} onClick={() => p.onControl(p.plc.runState, !run)}>
          {run ? 'RUN' : 'STOP'}
        </button>
        <button className="plc-prog" onClick={p.onProgram}>
          Programa
        </button>
      </div>
      <div className="plc-row">
        {p.plc.digitalInputs.map((i) => (
          <span key={i.address} className={`plc-bit ${bit(i.address)}`}>{i.address}</span>
        ))}
        <span className="plc-sep" />
        {p.plc.digitalOutputs.map((q) => (
          <span key={q.address} className={`plc-bit out ${bit(q.address)}`}>{q.address}</span>
        ))}
      </div>
      <div className="plc-row">
        {(p.plc.analogInputs ?? []).map((a) => {
          const v = powered ? p.mem?.analog[a.address] : undefined;
          return (
            <span key={a.address} className={`plc-ai ${v == null && powered ? 'bad' : ''}`}>
              {a.address}: {v == null ? '—' : `${v.toFixed(1)} ${a.unit}`}
            </span>
          );
        })}
      </div>
    </div>
  );
}

function truncate(s: string, n: number) {
  return s.length > n ? `${s.slice(0, Math.max(1, n - 1))}…` : s;
}
