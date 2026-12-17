import { useEffect, useState } from 'react';
import type { HmiWidget as Widget } from '@quadrolab/core';
import { formatValue, isWritable } from '@quadrolab/hmi';
import type { TagValue } from './useHmiLink';

interface Props {
  w: Widget;
  v?: TagValue;
  editing: boolean;
  online: boolean;
  onWrite(value: boolean | number): void;
}

/** Desenha um widget de IHM. Em edição, nenhum comando é enviado. */
export function HmiWidgetView({ w, v, editing, online, onWrite }: Props) {
  const val = v?.value;
  const bad = !!w.tag && (!online || !!v?.error || val === undefined);
  const title = v?.error ?? (w.tag ? `${w.tag.table} ${w.tag.address} (${w.tag.type})${w.tag.unit ? ` · unit ${w.tag.unit}` : ''}` : undefined);
  const can = !editing && online && !!w.tag && isWritable(w.tag);
  const color = w.color ?? '#22c55e';

  switch (w.type) {
    case 'label':
      return <div className="hw hw-label" title={title}>{w.text ?? w.label}</div>;

    case 'button': {
      const press = (on: boolean) => can && onWrite(on);
      return (
        <button
          className={`hw hw-button ${val === true ? 'on' : ''}`}
          style={{ ['--c' as string]: color }}
          disabled={!can}
          title={title}
          onPointerDown={(e) => {
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              /* sintético */
            }
            press(true);
          }}
          onPointerUp={() => press(false)}
          onPointerCancel={() => press(false)}
          onContextMenu={(e) => e.preventDefault()}
        >
          {w.label}
        </button>
      );
    }

    case 'switch':
      return (
        <button className={`hw hw-switch ${val === true ? 'on' : ''}`} style={{ ['--c' as string]: color }} disabled={!can} title={title} onClick={() => onWrite(!(val === true))}>
          <span className="hw-knob" />
          <span>{w.label}</span>
          <b>{val === undefined ? '—' : val ? 'LIG' : 'DES'}</b>
        </button>
      );

    case 'lamp':
      return (
        <div className={`hw hw-lamp ${bad ? 'bad' : ''}`} title={title}>
          <span className="hw-bulb" style={{ background: val === true ? color : undefined, boxShadow: val === true ? `0 0 16px ${color}` : undefined }} />
          <span>{w.label}</span>
        </div>
      );

    case 'value':
      return (
        <div className={`hw hw-value ${bad ? 'bad' : ''}`} title={title}>
          <span className="hw-caption">{w.label}</span>
          <span className="hw-number">
            {bad ? '####' : formatValue(val, w.decimals ?? 1)}
            {w.unit && <small> {w.unit}</small>}
          </span>
        </div>
      );

    case 'bar': {
      const n = typeof val === 'number' ? val : NaN;
      const min = w.min ?? 0;
      const max = w.max ?? 100;
      const pct = Number.isFinite(n) ? Math.max(0, Math.min(100, ((n - min) / (max - min)) * 100)) : 0;
      return (
        <div className={`hw hw-bar ${bad ? 'bad' : ''}`} title={title}>
          {w.label && <span className="hw-caption">{w.label}</span>}
          <div className="hw-track">
            <div className="hw-fill" style={{ width: `${pct}%`, background: color }} />
          </div>
          <span className="hw-scale">
            {min}
            <span>{max} {w.unit}</span>
          </span>
        </div>
      );
    }

    case 'setpoint':
      return <Setpoint w={w} v={v} can={can} bad={bad} title={title} onWrite={onWrite} />;

    case 'alarm': {
      const active = val === true || (typeof val === 'number' && val >= (w.threshold ?? 1));
      return (
        <div className={`hw hw-alarm ${active ? 'active' : ''} ${bad ? 'bad' : ''}`} style={{ ['--c' as string]: w.color ?? '#ef4444' }} title={title}>
          <span className="hw-alarm-icon">{active ? '⚠' : '✓'}</span>
          <span>{active ? w.text ?? w.label : `${w.label}: normal`}</span>
        </div>
      );
    }
  }
}

function Setpoint({ w, v, can, bad, title, onWrite }: { w: Widget; v?: TagValue; can: boolean; bad: boolean; title?: string; onWrite(v: number): void }) {
  const [text, setText] = useState('');
  const [dirty, setDirty] = useState(false);
  const current = typeof v?.value === 'number' ? v.value : undefined;
  useEffect(() => {
    if (!dirty && current !== undefined) setText(String(Number(current.toFixed(w.decimals ?? 1))));
  }, [current, dirty, w.decimals]);
  const send = () => {
    const n = Number(text.replace(',', '.'));
    if (!Number.isFinite(n)) return;
    const clamped = Math.max(w.min ?? -Infinity, Math.min(w.max ?? Infinity, n));
    onWrite(clamped);
    setDirty(false);
  };
  return (
    <div className={`hw hw-setpoint ${bad ? 'bad' : ''}`} title={title}>
      <span className="hw-caption">
        {w.label} <em>atual: {bad ? '####' : formatValue(current, w.decimals ?? 1)}{w.unit ? ` ${w.unit}` : ''}</em>
      </span>
      <div className="hw-sp-row">
        <input
          inputMode="decimal"
          value={text}
          disabled={!can}
          onChange={(e) => {
            setText(e.target.value);
            setDirty(true);
          }}
          onKeyDown={(e) => e.key === 'Enter' && send()}
        />
        <button disabled={!can || !dirty} onClick={send}>Enviar</button>
      </div>
    </div>
  );
}
