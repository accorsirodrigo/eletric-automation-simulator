/**
 * Data model do bridge: responde leituras a partir da última imagem enviada pelo navegador
 * e repassa escritas. Sem navegador conectado (ou simulação parada), responde 0x0B.
 */
import { ModbusException, ModbusExceptionCode as EX, type BitTable, type ModbusDataModel, type RegisterTable } from './data-model';
import { resolveUnit, type ModbusImage, type UnitImage } from './model';

export interface ForwardedWrite {
  unit: number;
  table: 'coil' | 'holding-register';
  address: number;
  values: (boolean | number)[];
}

export class ImageDataModel implements ModbusDataModel {
  private image: ModbusImage | null = null;

  constructor(private readonly onWrite: (w: ForwardedWrite) => void) {}

  setImage(image: ModbusImage | null): void {
    this.image = image;
  }

  get hasImage(): boolean {
    return this.image !== null;
  }

  private unit(unit: number): UnitImage {
    if (!this.image) throw new ModbusException(EX.GatewayTargetFailed, 'simulação não está rodando no navegador');
    const u = resolveUnit(unit, this.image.defaultUnit);
    const img = this.image.units[u];
    if (!img) throw new ModbusException(EX.GatewayPathUnavailable, `Unit ID ${unit} não existe`);
    if (img.offline) throw new ModbusException(EX.GatewayTargetFailed, `Unit ID ${u} sem alimentação`);
    return img;
  }

  readBits(unit: number, table: BitTable, address: number, quantity: number): boolean[] {
    const img = this.unit(unit)[table === 'coil' ? 'coil' : 'di'];
    return Array.from({ length: quantity }, (_, i) => img[address + i] === 1);
  }

  readRegisters(unit: number, table: RegisterTable, address: number, quantity: number): number[] {
    const img = this.unit(unit)[table === 'holding-register' ? 'hr' : 'ir'];
    return Array.from({ length: quantity }, (_, i) => img[address + i] ?? 0);
  }

  writeCoils(unit: number, address: number, values: boolean[]): void {
    const img = this.unit(unit);
    this.check(img.writable.coil, 'coil', address, values.length);
    values.forEach((v, i) => (img.coil[address + i] = v ? 1 : 0)); // leitura logo após a escrita já vê o valor
    this.onWrite({ unit: resolveUnit(unit, this.image!.defaultUnit), table: 'coil', address, values });
  }

  writeRegisters(unit: number, address: number, values: number[]): void {
    const img = this.unit(unit);
    this.check(img.writable.hr, 'holding-register', address, values.length);
    values.forEach((v, i) => (img.hr[address + i] = v & 0xffff));
    this.onWrite({ unit: resolveUnit(unit, this.image!.defaultUnit), table: 'holding-register', address, values });
  }

  private check(writable: number[], table: string, address: number, quantity: number) {
    for (let i = 0; i < quantity; i++) {
      if (!writable.includes(address + i)) throw new ModbusException(EX.IllegalDataAddress, `${table} ${address + i} não é gravável`);
    }
  }
}

/** Aplica uma escrita repassada pelo bridge num ModbusDataModel local (o modelo vivo no navegador). */
export function applyForwardedWrite(model: ModbusDataModel, w: ForwardedWrite): void {
  if (w.table === 'coil') model.writeCoils(w.unit, w.address, w.values.map((v) => v === true || v === 1));
  else model.writeRegisters(w.unit, w.address, w.values.map(Number));
}
