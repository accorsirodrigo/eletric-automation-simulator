/**
 * Modelo Modbus vivo sobre uma Simulation (sem Node: roda no CLI e no Web Worker do navegador).
 * Também gera a "imagem" (todos os valores atuais) que o navegador envia ao bridge.
 */
import type { ModbusTable } from '@quadrolab/core';
import type { Simulation } from '@quadrolab/engine';
import { ModbusException, ModbusExceptionCode as EX, type BitTable, type ModbusDataModel, type RegisterTable } from './data-model';
import { float32ToRegs, int16ToReg, regToInt16, regsToFloat32, uint32ToRegs, type WordOrder } from './encoding';
import { widthOf, type MapEntry, type ModbusLayout } from './layout';

export interface UnitImage {
  /** Equipamento não responde (CLP sem alimentação). */
  offline: boolean;
  coil: Record<number, 0 | 1>;
  di: Record<number, 0 | 1>;
  hr: Record<number, number>;
  ir: Record<number, number>;
  writable: { coil: number[]; hr: number[] };
}

export interface ModbusImage {
  units: Record<number, UnitImage>;
  defaultUnit?: number;
}

interface Cell {
  entry: MapEntry;
  /** Índice do registrador dentro da entrada (0 ou 1 para 32 bits). */
  part: number;
}

const TABLE_KEY: Record<ModbusTable, keyof Pick<UnitImage, 'coil' | 'di' | 'hr' | 'ir'>> = {
  coil: 'coil',
  'discrete-input': 'di',
  'holding-register': 'hr',
  'input-register': 'ir',
};

/** Resolve Unit ID 0/255 para a unidade padrão. */
export function resolveUnit(unit: number, defaultUnit: number | undefined): number {
  return (unit === 0 || unit === 255) && defaultUnit !== undefined ? defaultUnit : unit;
}

export class SimulationModbusModel implements ModbusDataModel {
  private readonly index = new Map<number, Map<ModbusTable, Map<number, Cell>>>();
  private readonly order: WordOrder;

  constructor(
    private readonly sim: Simulation,
    readonly layout: ModbusLayout,
  ) {
    if (layout.issues.length) throw new Error(`Mapa Modbus inválido:\n - ${layout.issues.join('\n - ')}`);
    this.order = layout.wordOrder;
    for (const u of layout.units) this.index.set(u.unit, new Map());
    for (const e of layout.entries) {
      const tables = this.index.get(e.unit)!;
      if (!tables.has(e.table)) tables.set(e.table, new Map());
      const t = tables.get(e.table)!;
      for (let part = 0; part < widthOf(e); part++) {
        if (t.has(e.address + part)) throw new Error(`Modbus: endereço ${e.table} ${e.address + part} do unit ${e.unit} usado duas vezes`);
        t.set(e.address + part, { entry: e, part });
      }
    }
  }

  /* ------------------------------ ModbusDataModel ------------------------------ */

  readBits(unit: number, table: BitTable, address: number, quantity: number): boolean[] {
    const cells = this.cellsFor(unit, table);
    return Array.from({ length: quantity }, (_, i) => {
      const c = cells?.get(address + i);
      return c ? this.registers(c.entry)[0] === 1 : false; // não mapeado = 0 (polling em bloco)
    });
  }

  readRegisters(unit: number, table: RegisterTable, address: number, quantity: number): number[] {
    const cells = this.cellsFor(unit, table);
    return Array.from({ length: quantity }, (_, i) => {
      const c = cells?.get(address + i);
      return c ? this.registers(c.entry)[c.part]! : 0;
    });
  }

  writeCoils(unit: number, address: number, values: boolean[]): void {
    const targets = this.writable(unit, 'coil', address, values.length);
    targets.forEach((c, i) => this.apply(c.entry, values[i]!));
  }

  writeRegisters(unit: number, address: number, values: number[]): void {
    const targets = this.writable(unit, 'holding-register', address, values.length);
    // float32 (MD): junta as duas metades da mesma entrada; metade ausente = valor atual
    const wide = new Map<MapEntry, number[]>();
    targets.forEach((c, i) => {
      if (widthOf(c.entry) === 1) return this.apply(c.entry, values[i]!);
      if (!wide.has(c.entry)) wide.set(c.entry, this.registers(c.entry).slice());
      wide.get(c.entry)![c.part] = values[i]! & 0xffff;
    });
    for (const [e, regs] of wide) this.apply(e, regsToFloat32(regs[0]!, regs[1]!, this.order));
  }

  /* ------------------------------ imagem para o bridge ------------------------------ */

  image(): ModbusImage {
    const units: Record<number, UnitImage> = {};
    for (const u of this.layout.units) {
      const img: UnitImage = { offline: this.offline(u.unit), coil: {}, di: {}, hr: {}, ir: {}, writable: { coil: [], hr: [] } };
      units[u.unit] = img;
      for (const e of this.layout.entries.filter((x) => x.unit === u.unit)) {
        if (e.access === 'rw') {
          const w = e.table === 'coil' ? img.writable.coil : e.table === 'holding-register' ? img.writable.hr : undefined;
          for (let k = 0; k < widthOf(e); k++) w?.push(e.address + k);
        }
        if (img.offline) continue;
        const regs = this.registers(e);
        const target = img[TABLE_KEY[e.table]] as Record<number, number>;
        regs.forEach((r, i) => (target[e.address + i] = r));
      }
    }
    return { units, ...(this.layout.defaultUnit !== undefined ? { defaultUnit: this.layout.defaultUnit } : {}) };
  }

  /* ------------------------------ interno ------------------------------ */

  private cellsFor(unit: number, table: ModbusTable) {
    const u = resolveUnit(unit, this.layout.defaultUnit);
    const tables = this.index.get(u);
    if (!tables) throw new ModbusException(EX.GatewayPathUnavailable, `Unit ID ${unit} não existe`);
    if (this.offline(u)) throw new ModbusException(EX.GatewayTargetFailed, `Unit ID ${u} sem alimentação`);
    return tables.get(table);
  }

  private writable(unit: number, table: 'coil' | 'holding-register', address: number, quantity: number): Cell[] {
    const cells = this.cellsFor(unit, table);
    const out: Cell[] = [];
    for (let i = 0; i < quantity; i++) {
      const c = cells?.get(address + i);
      if (!c || c.entry.access !== 'rw') throw new ModbusException(EX.IllegalDataAddress, `${table} ${address + i} não é gravável`);
      out.push(c);
    }
    return out; // valida tudo antes de aplicar
  }

  private offline(unit: number): boolean {
    const plc = this.layout.units.find((u) => u.unit === unit)?.plc;
    if (!plc) return false;
    return this.sim.getState(plc, this.sim.plcBehavior(plc).poweredState) !== true;
  }

  /** Valor atual de uma entrada, já em registradores de 16 bits (bit = [0|1]). */
  private registers(e: MapEntry): number[] {
    const s = e.source;
    if (s.kind === 'binding') {
      const v = this.sim.getState(s.component, s.state);
      return e.type === 'bool' ? [v === true ? 1 : 0] : [int16ToReg(typeof v === 'boolean' ? (v ? 1 : 0) : v)];
    }
    const mem = this.sim.plcMemory(s.component);
    switch (s.kind) {
      case 'plc-input':
      case 'plc-output':
      case 'plc-memory':
        return [mem.bits[s.address] ? 1 : 0];
      case 'plc-word':
        return [int16ToReg(mem.words[s.address] ?? 0)];
      case 'plc-real':
        return float32ToRegs(mem.reals?.[s.address] ?? 0, this.order);
      case 'plc-ai-raw': {
        const v = mem.analog[s.address];
        return [v == null ? 0x7fff : int16ToReg(((v - s.min) / (s.max - s.min)) * s.fullScale)];
      }
      case 'plc-ai-float': {
        const v = mem.analog[s.address];
        return float32ToRegs(v == null ? NaN : v, this.order);
      }
      case 'plc-aq-float': {
        const v = mem.aout?.[s.address] ?? 0;
        return float32ToRegs(Math.max(s.min, Math.min(s.max, v)), this.order);
      }
      case 'plc-timer':
        return uint32ToRegs(mem.timers[s.address]?.elapsedMs ?? 0, this.order);
      case 'plc-counter':
        return [int16ToReg(mem.counters?.[s.address]?.cv ?? 0)];
      case 'plc-pid': {
        const pid = mem.pids?.[s.address];
        const v = pid ? pid[s.field] : 0;
        return float32ToRegs(v == null ? NaN : v, this.order);
      }
    }
  }

  private apply(e: MapEntry, raw: boolean | number): void {
    const s = e.source;
    try {
      if (s.kind === 'plc-memory') this.sim.plcWrite(s.component, s.address, raw === true || raw === 1);
      else if (s.kind === 'plc-word') this.sim.plcWrite(s.component, s.address, regToInt16(Number(raw)));
      else if (s.kind === 'plc-real') this.sim.plcWrite(s.component, s.address, Number(raw));
      else if (s.kind === 'binding') {
        const def = this.sim.getStateDef(s.component, s.state);
        if (typeof raw === 'boolean') this.sim.setState(s.component, s.state, raw);
        else if (def?.type === 'boolean') this.sim.setState(s.component, s.state, raw !== 0);
        else {
          const signed = (def?.control?.min ?? 0) < 0;
          this.sim.setState(s.component, s.state, signed ? regToInt16(raw) : raw);
        }
      } else throw new ModbusException(EX.IllegalDataAddress);
    } catch (err) {
      if (err instanceof ModbusException) throw err;
      throw new ModbusException(EX.IllegalDataValue, (err as Error).message);
    }
  }
}
