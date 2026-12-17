/** Gera telas iniciais de IHM a partir do mapa Modbus do projeto (ponto de partida editável). */
import type { HmiConfig, HmiWidget } from '@quadrolab/core';
import type { ModbusLayout } from '@quadrolab/modbus';

let seq = 0;
const id = () => `w${Date.now().toString(36)}${(seq++).toString(36)}`;

export function generateHmi(layout: ModbusLayout): HmiConfig {
  const unit = layout.units[0];
  const cfg: HmiConfig = { connection: { unitId: unit?.unit ?? 1, pollMs: 200, wordOrder: layout.wordOrder }, screens: [] };
  if (!unit) {
    cfg.screens.push({ id: 'main', title: 'Operação', widgets: [{ id: id(), type: 'label', x: 40, y: 40, w: 600, h: 60, label: 'Sem CLP no projeto', text: 'Adicione um CLP ou um mapa Modbus.' }] });
    return cfg;
  }
  const entries = layout.entries.filter((e) => e.unit === unit.unit);
  const byKind = (k: string) => entries.filter((e) => e.source.kind === k);
  const short = (name: string) => name.replace(/^\S+ /, '').replace(/^%/, '');

  const op: HmiWidget[] = [{ id: id(), type: 'label', x: 24, y: 16, w: 976, h: 44, label: 'Título', text: `${unit.name} — operação` }];
  // comandos (M) e estados (Q)
  byKind('plc-memory').slice(0, 4).forEach((e, i) =>
    op.push({ id: id(), type: i === 0 ? 'button' : 'switch', x: 24 + i * 170, y: 80, w: 150, h: 72, label: `Comando ${short(e.name)}`, tag: { table: e.table, address: e.address, type: 'bool' }, color: '#22c55e' }),
  );
  byKind('plc-output').slice(0, 4).forEach((e, i) =>
    op.push({ id: id(), type: 'lamp', x: 24 + i * 170, y: 172, w: 150, h: 64, label: `Saída ${short(e.name)}`, tag: { table: e.table, address: e.address, type: 'bool' }, color: '#f59e0b' }),
  );
  byKind('plc-input').slice(0, 4).forEach((e, i) =>
    op.push({ id: id(), type: 'lamp', x: 24 + i * 170, y: 256, w: 150, h: 64, label: `Entrada ${short(e.name)}`, tag: { table: e.table, address: e.address, type: 'bool' }, color: '#22c55e' }),
  );
  // analógicas (float em engenharia) com barra
  byKind('plc-ai-float').slice(0, 2).forEach((e, i) => {
    const s = e.source as { min: number; max: number; unit: string };
    op.push({ id: id(), type: 'value', x: 712, y: 80 + i * 120, w: 288, h: 56, label: short(e.name).replace(/ \(.*\)/, ''), tag: { table: e.table, address: e.address, type: 'float32' }, unit: s.unit, decimals: 2 });
    op.push({ id: id(), type: 'bar', x: 712, y: 140 + i * 120, w: 288, h: 36, label: '', tag: { table: e.table, address: e.address, type: 'float32' }, min: s.min, max: s.max, unit: s.unit });
  });
  // setpoints
  byKind('plc-word').slice(0, 2).forEach((e, i) =>
    op.push({ id: id(), type: 'setpoint', x: 24 + i * 340, y: 352, w: 320, h: 80, label: `Setpoint ${short(e.name)}`, tag: { table: e.table, address: e.address, type: 'int16' }, decimals: 0, min: -32768, max: 32767 }),
  );
  // mapa manual: coils viram botões, DI lâmpadas, registradores displays
  entries
    .filter((e) => e.source.kind === 'binding')
    .slice(0, 8)
    .forEach((e, i) => {
      const type = e.table === 'coil' ? 'button' : e.table === 'discrete-input' ? 'lamp' : e.table === 'holding-register' ? 'setpoint' : 'value';
      op.push({ id: id(), type, x: 24 + (i % 4) * 250, y: 80 + Math.floor(i / 4) * 100, w: 230, h: 72, label: e.description ?? e.name, tag: { table: e.table, address: e.address, type: e.type === 'bool' ? 'bool' : 'int16' }, color: '#22c55e', decimals: 0 });
    });
  if (byKind('plc-ai-raw').length) {
    op.push({ id: id(), type: 'alarm', x: 24, y: 452, w: 640, h: 56, label: 'Alarme', text: 'Sinal analógico inválido (fio rompido ou fora da faixa)', tag: { table: 'input-register', address: (byKind('plc-ai-raw')[1] ?? byKind('plc-ai-raw')[0])!.address, type: 'int16' }, threshold: 32767, color: '#ef4444' });
  }
  cfg.screens.push({ id: 'main', title: 'Operação', widgets: op });

  // E/S completas (CPU + módulos de expansão) em grade, quando não cabem na operação
  const di = byKind('plc-input');
  const dq = byKind('plc-output');
  const ai = byKind('plc-ai-float');
  const aq = byKind('plc-aq-float');
  if (di.length > 4 || dq.length > 4 || ai.length > 2 || aq.length) {
    const io: HmiWidget[] = [{ id: id(), type: 'label', x: 24, y: 16, w: 976, h: 44, label: 'Título', text: `${unit.name} — entradas e saídas` }];
    let y = 72;
    const bits = (list: typeof di, color: string) => {
      list.forEach((e, i) =>
        io.push({ id: id(), type: 'lamp', x: 24 + (i % 8) * 124, y: y + Math.floor(i / 8) * 44, w: 116, h: 38, label: short(e.name), tag: { table: e.table, address: e.address, type: 'bool' }, color }),
      );
      if (list.length) y += Math.ceil(list.length / 8) * 44 + 12;
    };
    bits(di, '#22c55e');
    bits(dq, '#f59e0b');
    [...ai, ...aq].slice(0, 16).forEach((e, i) => {
      const s = e.source as { unit: string };
      io.push({ id: id(), type: 'value', x: 24 + (i % 4) * 248, y: y + Math.floor(i / 4) * 64, w: 236, h: 56, label: short(e.name).replace(/ \(.*\)/, ''), tag: { table: e.table, address: e.address, type: 'float32' }, unit: s.unit, decimals: 2 });
    });
    cfg.screens.push({ id: 'io', title: 'E/S', widgets: io });
  }

  const diag: HmiWidget[] = [{ id: id(), type: 'label', x: 24, y: 16, w: 976, h: 44, label: 'Título', text: `${unit.name} — diagnóstico` }];
  byKind('plc-timer').forEach((e, i) =>
    diag.push({ id: id(), type: 'value', x: 24 + (i % 4) * 250, y: 80, w: 230, h: 64, label: short(e.name), tag: { table: e.table, address: e.address, type: 'uint32', scale: { rawMin: 0, rawMax: 1000, engMin: 0, engMax: 1 } }, unit: 's', decimals: 2 }),
  );
  byKind('plc-ai-raw').forEach((e, i) =>
    diag.push({ id: id(), type: 'value', x: 24 + i * 250, y: 170, w: 230, h: 64, label: short(e.name), tag: { table: e.table, address: e.address, type: 'int16' }, decimals: 0 }),
  );
  byKind('plc-word').slice(0, 8).forEach((e, i) =>
    diag.push({ id: id(), type: 'value', x: 24 + (i % 4) * 250, y: 260 + Math.floor(i / 4) * 84, w: 230, h: 64, label: short(e.name), tag: { table: e.table, address: e.address, type: 'int16' }, decimals: 0 }),
  );
  if (diag.length > 1) cfg.screens.push({ id: 'diag', title: 'Diagnóstico', widgets: diag });
  return cfg;
}
