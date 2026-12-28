/**
 * Layout genérico de um componente a partir do manifesto: nenhum tipo é tratado
 * de forma especial; o tamanho sai do número de bornes e dos estados/behaviors.
 */
import type { ComponentManifest, TerminalDef } from '@quadrolab/core';

export const TERMINAL_SPACING = 30;
export const HEADER_H = 34;

export interface TerminalPoint {
  def: TerminalDef;
  x: number;
  y: number;
  side: 'top' | 'bottom';
}

export interface DeviceLayout {
  w: number;
  h: number;
  terminals: TerminalPoint[];
}

const cache = new Map<string, DeviceLayout>();

export function layoutOf(m: ComponentManifest): DeviceLayout {
  const key = `${m.id}@${m.version}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const top = m.terminals.filter((t) => (t.position?.y ?? 1) < 0.5).sort((a, b) => (a.position?.x ?? 0) - (b.position?.x ?? 0));
  const bottom = m.terminals.filter((t) => (t.position?.y ?? 1) >= 0.5).sort((a, b) => (a.position?.x ?? 0) - (b.position?.x ?? 0));
  const maxRow = Math.max(top.length, bottom.length, 1);

  const isPlc = m.behaviors.some((b) => b.type === 'plc-runtime');
  const hasSlider = (m.states ?? []).some((s) => s.control?.kind === 'slider');
  const hasSelector = (m.states ?? []).some((s) => s.control?.kind === 'selector');
  const hasProcess = m.behaviors.some((b) => b.type === 'process');
  const hasMcu = m.behaviors.some((b) => b.type === 'mcu');
  const sliders = (m.states ?? []).filter((s) => s.control?.kind === 'slider').length;
  const meters = m.behaviors.filter((b) => b.type === 'analog-meter').length;

  const w = Math.max(112, maxRow * TERMINAL_SPACING + 16, hasSelector ? 150 : 0, isPlc ? 300 : 0, hasProcess ? 190 : 0);
  // altura que os controles e as contagens de temporizador pedem (mesmas medidas do CSS da face)
  const rows = [
    ...(m.states ?? []).map((s) => (s.control ? (s.control.kind === 'slider' ? 44 : 28) : 0)).filter(Boolean),
    ...m.behaviors.filter((b) => b.type === 'timer' && b.elapsed).map(() => 26),
    ...m.behaviors.filter((b) => b.type === 'current-sensor').map(() => 26),
  ];
  const need = rows.reduce((a, b) => a + b, 0) + Math.max(0, rows.length - 1) * 5;
  // processo: barra + chaves de estado + indicadores + sliders
  // microcontrolador: linha do firmware + PWM + controles (RESET)
  const h = isPlc ? 172 : hasProcess ? 160 + meters * 22 + sliders * 40 : hasMcu ? Math.max(150, 50 + need + 34 + 52) : Math.max(hasSlider ? 128 : 118, 50 + need + 34);

  const row = (list: TerminalDef[], side: 'top' | 'bottom'): TerminalPoint[] => {
    const span = (list.length - 1) * TERMINAL_SPACING;
    const x0 = w / 2 - span / 2;
    return list.map((def, i) => ({ def, x: x0 + i * TERMINAL_SPACING, y: side === 'top' ? 0 : h, side }));
  };

  const layout = { w, h, terminals: [...row(top, 'top'), ...row(bottom, 'bottom')] };
  cache.set(key, layout);
  return layout;
}

/** Cor de um rótulo de potencial ("G1+", "G1-", "F1~L2"). */
export function potentialColor(labels: string[] | undefined): string | undefined {
  if (!labels?.length) return undefined;
  if (labels.length > 1 && new Set(labels.map(classOf)).size > 1) return '#ff3df2'; // curto
  return colorOfClass(classOf(labels[0]!));
}

function classOf(label: string): string {
  if (label.endsWith('+')) return '+';
  if (label.endsWith('-')) return '-';
  const phase = label.split('~')[1] ?? '';
  return `~${phase}`;
}

function colorOfClass(cls: string): string {
  if (cls === '+') return '#ef4444';
  if (cls === '-') return '#3b82f6';
  if (cls.endsWith('L1')) return '#d97706';
  if (cls.endsWith('L2')) return '#e5e7eb';
  if (cls.endsWith('L3')) return '#a3a3a3';
  return '#22c55e';
}

export const WIRE_COLORS = [
  { value: '#8295aa', label: 'Cinza' },
  { value: '#e76f52', label: 'Vermelho' },
  { value: '#458dde', label: 'Azul' },
  { value: '#d6c16b', label: 'Amarelo' },
  { value: '#6fbf73', label: 'Verde' },
  { value: '#9384d4', label: 'Violeta' },
  { value: '#ce7553', label: 'Marrom' },
  { value: '#f0f0f0', label: 'Branco' },
];
