import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { ModbusException, ModbusExceptionCode as EX, type ModbusDataModel } from './data-model';

export interface ModbusTcpServerOptions {
  host?: string;
  port?: number;
  /** Chamado a cada requisição (log/diagnóstico). */
  /** Chamado quando clientes conectam/desconectam. */
  onConnections?: (count: number, remote: string) => void;
  onRequest?: (info: { unitId: number; functionCode: number; remote: string; exception?: number; message?: string }) => void;
}

const MAX_READ_BITS = 2000;
const MAX_READ_REGS = 125;
const MAX_WRITE_BITS = 1968;
const MAX_WRITE_REGS = 123;

/**
 * Servidor Modbus TCP mínimo, sem dependências.
 * Funções: 01, 02, 03, 04, 05, 06, 15, 16. O Unit ID é repassado ao data model (roteamento por equipamento).
 */
export class ModbusTcpServer {
  private server?: Server;
  private readonly sockets = new Set<Socket>();

  constructor(
    private readonly model: ModbusDataModel,
    private readonly options: ModbusTcpServerOptions = {},
  ) {}

  async listen(): Promise<AddressInfo> {
    const server = createServer((socket) => this.handle(socket));
    this.server = server;
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(this.options.port ?? 5020, this.options.host ?? '127.0.0.1', () => resolve());
    });
    return server.address() as AddressInfo;
  }

  async close(): Promise<void> {
    this.sockets.forEach((s) => s.destroy());
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
  }

  private handle(socket: Socket): void {
    this.sockets.add(socket);
    socket.setNoDelay(true);
    const remote = `${socket.remoteAddress ?? '?'}:${socket.remotePort ?? '?'}`;
    this.options.onConnections?.(this.sockets.size, remote);
    let buffer = Buffer.alloc(0);

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      // um chunk pode trazer vários frames (pipelining) ou frame parcial
      while (buffer.length >= 7) {
        const length = buffer.readUInt16BE(4);
        if (length < 2 || length > 254) {
          socket.destroy(); // frame inválido: descarta a conexão
          return;
        }
        if (buffer.length < 6 + length) break;
        const frame = buffer.subarray(0, 6 + length);
        buffer = buffer.subarray(6 + length);
        if (frame.readUInt16BE(2) !== 0) continue; // protocolo != Modbus
        socket.write(this.process(frame, remote));
      }
    });
    socket.on('error', () => undefined);
    socket.on('close', () => {
      this.sockets.delete(socket);
      this.options.onConnections?.(this.sockets.size, remote);
    });
  }

  /** Processa um frame MBAP completo e devolve a resposta. Público para testes. */
  process(frame: Buffer, remote = 'test'): Buffer {
    const transactionId = frame.readUInt16BE(0);
    const unitId = frame.readUInt8(6);
    const pdu = frame.subarray(7);
    const fc = pdu.readUInt8(0);
    let response: Buffer;
    let exception: number | undefined;
    let message: string | undefined;
    try {
      response = this.execute(unitId, fc, pdu);
    } catch (err) {
      exception = err instanceof ModbusException ? err.code : EX.ServerDeviceFailure;
      message = (err as Error).message;
      response = Buffer.from([fc | 0x80, exception]);
    }
    this.options.onRequest?.({ unitId, functionCode: fc, remote, ...(exception ? { exception, message } : {}) });
    const header = Buffer.alloc(7);
    header.writeUInt16BE(transactionId, 0);
    header.writeUInt16BE(0, 2);
    header.writeUInt16BE(response.length + 1, 4);
    header.writeUInt8(unitId, 6);
    return Buffer.concat([header, response]);
  }

  private execute(unit: number, fc: number, pdu: Buffer): Buffer {
    const need = (n: number) => {
      if (pdu.length < n) throw new ModbusException(EX.IllegalDataValue, 'PDU curto');
    };
    switch (fc) {
      case 0x01:
      case 0x02: {
        need(5);
        const address = pdu.readUInt16BE(1);
        const quantity = pdu.readUInt16BE(3);
        if (quantity < 1 || quantity > MAX_READ_BITS) throw new ModbusException(EX.IllegalDataValue);
        const bits = this.model.readBits(unit, fc === 0x01 ? 'coil' : 'discrete-input', address, quantity);
        const bytes = Buffer.alloc(Math.ceil(quantity / 8));
        bits.forEach((b, i) => {
          if (b) bytes[i >> 3]! |= 1 << (i & 7);
        });
        return Buffer.concat([Buffer.from([fc, bytes.length]), bytes]);
      }
      case 0x03:
      case 0x04: {
        need(5);
        const address = pdu.readUInt16BE(1);
        const quantity = pdu.readUInt16BE(3);
        if (quantity < 1 || quantity > MAX_READ_REGS) throw new ModbusException(EX.IllegalDataValue);
        const regs = this.model.readRegisters(unit, fc === 0x03 ? 'holding-register' : 'input-register', address, quantity);
        const out = Buffer.alloc(2 + quantity * 2);
        out.writeUInt8(fc, 0);
        out.writeUInt8(quantity * 2, 1);
        regs.forEach((v, i) => out.writeUInt16BE(v & 0xffff, 2 + i * 2));
        return out;
      }
      case 0x05: {
        need(5);
        const address = pdu.readUInt16BE(1);
        const value = pdu.readUInt16BE(3);
        if (value !== 0xff00 && value !== 0x0000) throw new ModbusException(EX.IllegalDataValue);
        this.model.writeCoils(unit, address, [value === 0xff00]);
        return Buffer.from(pdu.subarray(0, 5)); // eco
      }
      case 0x06: {
        need(5);
        this.model.writeRegisters(unit, pdu.readUInt16BE(1), [pdu.readUInt16BE(3)]);
        return Buffer.from(pdu.subarray(0, 5));
      }
      case 0x0f: {
        need(6);
        const address = pdu.readUInt16BE(1);
        const quantity = pdu.readUInt16BE(3);
        const byteCount = pdu.readUInt8(5);
        if (quantity < 1 || quantity > MAX_WRITE_BITS || byteCount !== Math.ceil(quantity / 8)) {
          throw new ModbusException(EX.IllegalDataValue);
        }
        need(6 + byteCount);
        const values = Array.from({ length: quantity }, (_, i) => ((pdu[6 + (i >> 3)]! >> (i & 7)) & 1) === 1);
        this.model.writeCoils(unit, address, values);
        return Buffer.from(pdu.subarray(0, 5));
      }
      case 0x10: {
        need(6);
        const address = pdu.readUInt16BE(1);
        const quantity = pdu.readUInt16BE(3);
        const byteCount = pdu.readUInt8(5);
        if (quantity < 1 || quantity > MAX_WRITE_REGS || byteCount !== quantity * 2) throw new ModbusException(EX.IllegalDataValue);
        need(6 + byteCount);
        const values = Array.from({ length: quantity }, (_, i) => pdu.readUInt16BE(6 + i * 2));
        this.model.writeRegisters(unit, address, values);
        return Buffer.from(pdu.subarray(0, 5));
      }
      default:
        throw new ModbusException(EX.IllegalFunction);
    }
  }
}
