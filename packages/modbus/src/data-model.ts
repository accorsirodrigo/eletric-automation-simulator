/** Códigos de exceção Modbus usados pelo servidor. */
export const ModbusExceptionCode = {
  IllegalFunction: 0x01,
  IllegalDataAddress: 0x02,
  IllegalDataValue: 0x03,
  ServerDeviceFailure: 0x04,
  /** Unit ID que não existe no projeto. */
  GatewayPathUnavailable: 0x0a,
  /** Equipamento existe mas não responde (CLP sem alimentação, simulação parada, navegador desconectado). */
  GatewayTargetFailed: 0x0b,
} as const;

export class ModbusException extends Error {
  constructor(public readonly code: number, message?: string) {
    super(message ?? `Modbus exception 0x${code.toString(16).padStart(2, '0')}`);
  }
}

export type BitTable = 'coil' | 'discrete-input';
export type RegisterTable = 'holding-register' | 'input-register';

/**
 * Fonte de dados do servidor. O servidor só fala protocolo; quem decide o que
 * cada endereço significa é o data model (simulação, espelho do navegador, memória).
 */
export interface ModbusDataModel {
  readBits(unit: number, table: BitTable, address: number, quantity: number): boolean[];
  readRegisters(unit: number, table: RegisterTable, address: number, quantity: number): number[];
  /** Deve ser atômico: valida todos os endereços antes de aplicar. */
  writeCoils(unit: number, address: number, values: boolean[]): void;
  writeRegisters(unit: number, address: number, values: number[]): void;
}

/** Data model em memória (um único equipamento, qualquer Unit ID) — testes e mocks. */
export class MemoryDataModel implements ModbusDataModel {
  readonly coils: boolean[];
  readonly discreteInputs: boolean[];
  readonly holding: number[];
  readonly input: number[];

  constructor(size = 1000) {
    this.coils = Array<boolean>(size).fill(false);
    this.discreteInputs = Array<boolean>(size).fill(false);
    this.holding = Array<number>(size).fill(0);
    this.input = Array<number>(size).fill(0);
  }

  private range<T>(arr: T[], address: number, quantity: number): T[] {
    if (address < 0 || address + quantity > arr.length) throw new ModbusException(ModbusExceptionCode.IllegalDataAddress);
    return arr.slice(address, address + quantity);
  }

  readBits(_unit: number, table: BitTable, address: number, quantity: number): boolean[] {
    return this.range(table === 'coil' ? this.coils : this.discreteInputs, address, quantity);
  }

  readRegisters(_unit: number, table: RegisterTable, address: number, quantity: number): number[] {
    return this.range(table === 'holding-register' ? this.holding : this.input, address, quantity);
  }

  writeCoils(_unit: number, address: number, values: boolean[]): void {
    this.range(this.coils, address, values.length);
    values.forEach((v, i) => (this.coils[address + i] = v));
  }

  writeRegisters(_unit: number, address: number, values: number[]): void {
    this.range(this.holding, address, values.length);
    values.forEach((v, i) => (this.holding[address + i] = v & 0xffff));
  }
}
