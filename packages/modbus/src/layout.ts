/**
 * Mapa de endereços Modbus de um projeto, derivado só de projeto + manifestos (sem simulação).
 * Usado para validar, documentar (tabela na UI/CLI) e montar o modelo vivo.
 */
import { resolvePlcSystems, type ComponentRegistry, type ModbusTable, type PlcRuntimeBehavior, type Project } from '@quadrolab/core';
import type { WordOrder } from './encoding';

export type ValueType = 'bool' | 'int16' | 'uint16' | 'float32' | 'uint32';

export type EntrySource =
  | { kind: 'plc-input' | 'plc-output' | 'plc-memory'; component: string; address: string }
  | { kind: 'plc-word'; component: string; address: string }
  | { kind: 'plc-real'; component: string; address: string }
  | { kind: 'plc-ai-raw' | 'plc-ai-float'; component: string; address: string; min: number; max: number; unit: string; fullScale: number }
  | { kind: 'plc-timer'; component: string; address: string }
  | { kind: 'plc-counter'; component: string; address: string }
  | { kind: 'plc-pid'; component: string; address: string; field: 'sp' | 'pv' | 'out' }
  | { kind: 'plc-aq-float'; component: string; address: string; min: number; max: number; unit: string }
  | { kind: 'binding'; component: string; state: string };

export interface MapEntry {
  unit: number;
  table: ModbusTable;
  /** Endereço base 0 (o primeiro registrador, para tipos de 32 bits). */
  address: number;
  type: ValueType;
  access: 'r' | 'rw';
  /** Nome legível: "PLC1 %I0", "PLC1 AI0 (float)", "S1.pressed". */
  name: string;
  description?: string;
  source: EntrySource;
}

export interface UnitInfo {
  unit: number;
  name: string;
  /** Tag do CLP, quando a unidade é um CLP. */
  plc?: string;
}

export interface ModbusLayout {
  units: UnitInfo[];
  entries: MapEntry[];
  wordOrder: WordOrder;
  /** Unidade respondida por Unit ID 0 ou 255 (clientes que não configuram o ID). */
  defaultUnit?: number;
  issues: string[];
}

export const NOTATION_OFFSET: Record<ModbusTable, number> = {
  coil: 1,
  'discrete-input': 10001,
  'input-register': 30001,
  'holding-register': 40001,
};

/** Notação 1-based usual em SCADA/IHM (00001, 10001, 30001, 40001). */
export function notation(table: ModbusTable, address: number): string {
  const n = NOTATION_OFFSET[table] + address;
  return table === 'coil' ? String(n).padStart(5, '0') : String(n);
}

export function buildModbusLayout(project: Project, registry: ComponentRegistry): ModbusLayout {
  const cfg = project.modbus;
  const issues: string[] = [];
  const units: UnitInfo[] = [];
  const entries: MapEntry[] = [];
  const used = new Set<number>();

  // behavior efetivo: CPU + módulos de expansão acoplados (endereços globais)
  const systems = resolvePlcSystems(project, registry).systems;
  const plcs = project.components
    .map((c) => ({ c, b: systems.get(c.id)?.behavior }))
    .filter((x): x is { c: (typeof project.components)[number]; b: PlcRuntimeBehavior } => !!x.b?.modbus);

  for (const tag of Object.keys(cfg?.plcUnits ?? {})) {
    if (!plcs.some((p) => p.c.id === tag)) issues.push(`modbus.plcUnits: "${tag}" não é um CLP com Modbus`);
  }
  const explicit = Object.entries(cfg?.plcUnits ?? {}).filter(([tag]) => plcs.some((p) => p.c.id === tag));
  for (const [tag, u] of explicit) {
    if (!Number.isInteger(u) || u < 1 || u > 247) issues.push(`modbus.plcUnits.${tag}: Unit ID ${u} fora de 1..247`);
    if (used.has(u)) issues.push(`modbus: Unit ID ${u} repetido`);
    used.add(u);
  }
  const nextFree = () => {
    let u = 1;
    while (used.has(u)) u++;
    used.add(u);
    return u;
  };

  for (const { c, b } of plcs) {
    const unit = cfg?.plcUnits?.[c.id] ?? nextFree();
    const mb = b.modbus!;
    units.push({ unit, name: `${c.id} (CLP)`, plc: c.id });
    const add = (e: Omit<MapEntry, 'unit'>) => entries.push({ unit, ...e });
    b.digitalInputs.forEach((io, i) =>
      add({ table: 'discrete-input', address: mb.inputs + i, type: 'bool', access: 'r', name: `${c.id} %${io.address}`, source: { kind: 'plc-input', component: c.id, address: io.address } }),
    );
    b.digitalOutputs.forEach((io, i) =>
      add({ table: 'coil', address: mb.outputs + i, type: 'bool', access: 'r', name: `${c.id} %${io.address}`, source: { kind: 'plc-output', component: c.id, address: io.address } }),
    );
    for (let i = 0; i < b.memoryBits; i++) {
      add({ table: 'coil', address: mb.memory + i, type: 'bool', access: 'rw', name: `${c.id} %M${i}`, source: { kind: 'plc-memory', component: c.id, address: `M${i}` } });
    }
    for (let i = 0; i < (b.memoryWords ?? 0); i++) {
      add({ table: 'holding-register', address: mb.words + i, type: 'int16', access: 'rw', name: `${c.id} %MW${i}`, source: { kind: 'plc-word', component: c.id, address: `MW${i}` } });
    }
    if (mb.reals !== undefined) {
      for (let i = 0; i < (b.memoryReals ?? 0); i++) {
        add({ table: 'holding-register', address: mb.reals + i * 2, type: 'float32', access: 'rw', name: `${c.id} %MD${i}`, description: 'REAL (float32)', source: { kind: 'plc-real', component: c.id, address: `MD${i}` } });
      }
    }
    (b.analogInputs ?? []).forEach((ai, i) => {
      const base = { component: c.id, address: ai.address, min: ai.min, max: ai.max, unit: ai.unit, fullScale: mb.analogRawFullScale };
      add({
        table: 'input-register', address: mb.analogRaw + i, type: 'int16', access: 'r', name: `${c.id} %${ai.address} (bruto)`,
        description: `${ai.min}–${ai.max} ${ai.unit} → 0–${mb.analogRawFullScale}; falha = 32767`,
        source: { kind: 'plc-ai-raw', ...base },
      });
      add({
        table: 'input-register', address: mb.analogFloat + i * 2, type: 'float32', access: 'r', name: `${c.id} %${ai.address} (${ai.unit})`,
        description: `valor em ${ai.unit}; falha = NaN`,
        source: { kind: 'plc-ai-float', ...base },
      });
    });
    if (mb.analogOutFloat !== undefined) {
      (b.analogOutputs ?? []).forEach((aq, i) =>
        add({
          table: 'input-register', address: mb.analogOutFloat! + i * 2, type: 'float32', access: 'r', name: `${c.id} %${aq.address} (${aq.unit})`,
          description: `saída analógica ${aq.min}–${aq.max} ${aq.unit}`,
          source: { kind: 'plc-aq-float', component: c.id, address: aq.address, min: aq.min, max: aq.max, unit: aq.unit },
        }),
      );
    }
    for (let i = 0; i < b.timers; i++) {
      add({ table: 'input-register', address: mb.timerElapsed + i * 2, type: 'uint32', access: 'r', name: `${c.id} T${i}.ET`, description: 'tempo decorrido em ms', source: { kind: 'plc-timer', component: c.id, address: `T${i}` } });
    }
    if (mb.counterValue !== undefined) {
      for (let i = 0; i < (b.counters ?? 0); i++) {
        add({ table: 'input-register', address: mb.counterValue + i, type: 'int16', access: 'r', name: `${c.id} C${i}.CV`, description: 'valor atual do contador', source: { kind: 'plc-counter', component: c.id, address: `C${i}` } });
      }
    }
    if (mb.pidFloat !== undefined) {
      for (let i = 0; i < (b.pidLoops ?? 0); i++) {
        (['sp', 'pv', 'out'] as const).forEach((field, k) =>
          add({
            table: 'input-register', address: mb.pidFloat! + i * 6 + k * 2, type: 'float32', access: 'r', name: `${c.id} PID${i}.${field.toUpperCase()}`,
            description: { sp: 'setpoint', pv: 'variável de processo (NaN = falha)', out: 'saída calculada' }[field],
            source: { kind: 'plc-pid', component: c.id, address: `PID${i}`, field },
          }),
        );
      }
    }
  }

  const bindings = cfg?.bindings ?? [];
  if (bindings.length) {
    let unit = cfg?.unitId;
    if (unit === undefined) unit = nextFree();
    else if (used.has(unit)) issues.push(`modbus.unitId ${unit} já usado por um CLP`);
    else used.add(unit);
    if (unit < 1 || unit > 247) issues.push(`modbus.unitId ${unit} fora de 1..247`);
    units.push({ unit, name: 'Mapa manual' });
    for (const b of bindings) {
      const [component, state] = b.ref.split('.') as [string, string];
      const c = project.components.find((x) => x.id === component);
      const def = c && registry.has(c.type) ? registry.get(c.type).states?.find((s) => s.id === state) : undefined;
      const bit = b.table === 'coil' || b.table === 'discrete-input';
      entries.push({
        unit,
        table: b.table,
        address: b.address,
        type: bit ? 'bool' : 'int16',
        access: b.table === 'coil' || b.table === 'holding-register' ? 'rw' : 'r',
        name: b.ref,
        ...(b.description || def?.label ? { description: b.description ?? def?.label } : {}),
        source: { kind: 'binding', component, state },
      });
    }
  }

  // sobreposição (ex.: muitos módulos de saída invadindo a área de memórias M)
  const cells = new Map<string, string>();
  for (const e of entries) {
    for (let k = 0; k < widthOf(e); k++) {
      const key = `${e.unit}:${e.table}:${e.address + k}`;
      const prev = cells.get(key);
      if (prev) issues.push(`modbus unit ${e.unit}: ${e.table} ${e.address + k} usado por "${prev}" e "${e.name}"`);
      else cells.set(key, e.name);
    }
  }

  units.sort((a, b) => a.unit - b.unit);
  return { units, entries, wordOrder: cfg?.wordOrder ?? 'ABCD', defaultUnit: units[0]?.unit, issues };
}

/** Registradores ocupados por uma entrada (32 bits = 2). */
export function widthOf(e: MapEntry): number {
  return e.type === 'float32' || e.type === 'uint32' ? 2 : 1;
}
