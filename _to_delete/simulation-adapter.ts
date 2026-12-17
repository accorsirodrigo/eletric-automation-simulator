import type { ModbusBinding, ModbusConfig, ModbusTable } from '@quadrolab/core';
import type { Simulation } from '@quadrolab/engine';
import { ModbusException, ModbusExceptionCode as EX, type BitTable, type ModbusDataModel, type RegisterTable } from './data-model';

interface Target {
  component: string;
  state: string;
  binding: ModbusBinding;
}

/**
 * Liga o mapa Modbus do projeto aos estados da simulação.
 * - coil            → estado booleano controlável (rw)   ex.: botão
 * - discrete-input  → estado booleano qualquer (ro)       ex.: bobina, sinaleiro
 * - holding-register→ estado numérico controlável (rw)   ex.: setpoint, sensor simulado
 * - input-register  → estado numérico qualquer (ro)       ex.: valor analógico
 *
 * Leitura de endereço não mapeado devolve 0 (facilita polling em bloco);
 * escrita em endereço não mapeado devolve exceção 02.
 */
export class SimulationModbusAdapter implements ModbusDataModel {
  private readonly tables = new Map<ModbusTable, Map<number, Target>>();

  constructor(
    private readonly sim: Simulation,
    config: ModbusConfig,
  ) {
    for (const b of config.bindings) {
      const [component, state] = b.ref.split('.') as [string, string];
      if (!this.tables.has(b.table)) this.tables.set(b.table, new Map());
      this.tables.get(b.table)!.set(b.address, { component, state, binding: b });
    }
  }

  bindings(): ModbusBinding[] {
    return [...this.tables.values()].flatMap((m) => [...m.values()].map((t) => t.binding));
  }

  private checkRange(address: number, quantity: number): void {
    if (address < 0 || address + quantity > 0x10000) throw new ModbusException(EX.IllegalDataAddress);
  }

  readBits(table: BitTable, address: number, quantity: number): boolean[] {
    this.checkRange(address, quantity);
    const map = this.tables.get(table);
    return Array.from({ length: quantity }, (_, i) => {
      const t = map?.get(address + i);
      return t ? this.sim.getState(t.component, t.state) === true : false;
    });
  }

  readRegisters(table: RegisterTable, address: number, quantity: number): number[] {
    this.checkRange(address, quantity);
    const map = this.tables.get(table);
    return Array.from({ length: quantity }, (_, i) => {
      const t = map?.get(address + i);
      if (!t) return 0;
      const v = this.sim.getState(t.component, t.state);
      return toUint16(typeof v === 'boolean' ? (v ? 1 : 0) : v);
    });
  }

  writeCoils(address: number, values: boolean[]): void {
    const targets = this.resolveWritable('coil', address, values.length);
    targets.forEach((t, i) => this.sim.setState(t.component, t.state, values[i]!));
  }

  writeRegisters(address: number, values: number[]): void {
    const targets = this.resolveWritable('holding-register', address, values.length);
    targets.forEach((t, i) => {
      const def = this.sim.getStateDef(t.component, t.state);
      const raw = values[i]!;
      // registrador assinado se o estado aceita valores negativos
      const v = def?.control?.min !== undefined && def.control.min < 0 && raw > 0x7fff ? raw - 0x10000 : raw;
      this.sim.setState(t.component, t.state, def?.type === 'boolean' ? v !== 0 : v);
    });
  }

  private resolveWritable(table: 'coil' | 'holding-register', address: number, quantity: number): Target[] {
    this.checkRange(address, quantity);
    const map = this.tables.get(table);
    const targets: Target[] = [];
    for (let i = 0; i < quantity; i++) {
      const t = map?.get(address + i);
      if (!t) throw new ModbusException(EX.IllegalDataAddress, `${table} ${address + i} não mapeado`);
      targets.push(t);
    }
    return targets; // valida tudo antes de aplicar qualquer escrita
  }
}

function toUint16(v: number): number {
  const n = Math.round(v);
  if (n < 0) return Math.max(n, -0x8000) & 0xffff; // complemento de dois
  return Math.min(n, 0xffff);
}
