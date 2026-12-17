/**
 * Cliente Modbus TCP mínimo (Node): uma requisição por vez por conexão, timeout e reconexão.
 * Usado pelo bridge para atender a IHM — funciona com o CLP simulado ou com um CLP real.
 */
import { Socket } from 'node:net';
import { ModbusException } from './data-model';

export interface ModbusRequest {
  unit: number;
  fc: 1 | 2 | 3 | 4 | 5 | 6 | 15 | 16;
  address: number;
  quantity?: number;
  values?: (boolean | number)[];
}

interface Pending {
  tid: number;
  resolve(pdu: Buffer): void;
  reject(e: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

const u16 = (n: number) => [(n >> 8) & 0xff, n & 0xff];

export class ModbusTcpClient {
  private socket?: Socket;
  private connecting?: Promise<void>;
  private buf = Buffer.alloc(0);
  private tid = 0;
  private pending?: Pending;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    readonly host: string,
    readonly port: number,
    private readonly timeoutMs = 1500,
  ) {}

  /** Executa uma requisição e devolve os dados lidos (bits ou registradores) ou [] para escrita. */
  execute(req: ModbusRequest): Promise<(boolean | number)[]> {
    const run = async () => decode(req, await this.send(req.unit, encode(req)));
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  close(): void {
    this.socket?.destroy();
    this.socket = undefined;
  }

  private async ensure(): Promise<Socket> {
    if (this.socket && !this.socket.destroyed) return this.socket;
    if (!this.connecting) {
      this.connecting = new Promise<void>((resolve, reject) => {
        const s = new Socket();
        s.setNoDelay(true);
        const fail = (e: Error) => {
          this.connecting = undefined;
          reject(e);
        };
        s.once('error', fail);
        s.connect(this.port, this.host, () => {
          s.off('error', fail);
          s.on('error', () => s.destroy());
          s.on('close', () => {
            if (this.socket === s) this.socket = undefined;
            this.pending?.reject(new Error('conexão fechada'));
          });
          s.on('data', (d) => this.onData(d));
          this.socket = s;
          this.buf = Buffer.alloc(0);
          this.connecting = undefined;
          resolve();
        });
        setTimeout(() => {
          if (!this.socket) {
            s.destroy();
            fail(new Error(`sem resposta de ${this.host}:${this.port}`));
          }
        }, this.timeoutMs);
      });
    }
    await this.connecting;
    return this.socket!;
  }

  private async send(unit: number, pdu: number[]): Promise<Buffer> {
    const socket = await this.ensure();
    const tid = (this.tid = (this.tid + 1) & 0xffff);
    const frame = Buffer.from([...u16(tid), 0, 0, ...u16(pdu.length + 1), unit & 0xff, ...pdu]);
    return new Promise<Buffer>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending = undefined;
        reject(new Error(`timeout (${this.timeoutMs} ms) em ${this.host}:${this.port} unit ${unit}`));
      }, this.timeoutMs);
      this.pending = {
        tid,
        timer,
        resolve: (b) => {
          clearTimeout(timer);
          this.pending = undefined;
          resolve(b);
        },
        reject: (e) => {
          clearTimeout(timer);
          this.pending = undefined;
          reject(e);
        },
      };
      socket.write(frame);
    });
  }

  private onData(d: Buffer) {
    this.buf = Buffer.concat([this.buf, d]);
    while (this.buf.length >= 7 && this.buf.length >= 6 + this.buf.readUInt16BE(4)) {
      const len = 6 + this.buf.readUInt16BE(4);
      const frame = this.buf.subarray(0, len);
      this.buf = this.buf.subarray(len);
      if (this.pending && frame.readUInt16BE(0) === this.pending.tid) this.pending.resolve(frame.subarray(7));
    }
  }
}

function encode(r: ModbusRequest): number[] {
  const q = r.quantity ?? r.values?.length ?? 1;
  switch (r.fc) {
    case 1:
    case 2:
    case 3:
    case 4:
      return [r.fc, ...u16(r.address), ...u16(q)];
    case 5:
      return [5, ...u16(r.address), r.values?.[0] === true || r.values?.[0] === 1 ? 0xff : 0, 0];
    case 6:
      return [6, ...u16(r.address), ...u16(Number(r.values?.[0] ?? 0) & 0xffff)];
    case 15: {
      const bits = (r.values ?? []).map((v) => v === true || v === 1);
      const bytes = Array.from({ length: Math.ceil(bits.length / 8) }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((a, b, j) => a | ((b ? 1 : 0) << j), 0));
      return [15, ...u16(r.address), ...u16(bits.length), bytes.length, ...bytes];
    }
    case 16: {
      const regs = (r.values ?? []).map((v) => Number(v) & 0xffff);
      return [16, ...u16(r.address), ...u16(regs.length), regs.length * 2, ...regs.flatMap(u16)];
    }
  }
}

function decode(r: ModbusRequest, pdu: Buffer): (boolean | number)[] {
  const fc = pdu.readUInt8(0);
  if (fc & 0x80) throw new ModbusException(pdu.readUInt8(1));
  const q = r.quantity ?? 1;
  if (fc === 1 || fc === 2) return Array.from({ length: q }, (_, i) => ((pdu[2 + (i >> 3)]! >> (i & 7)) & 1) === 1);
  if (fc === 3 || fc === 4) return Array.from({ length: q }, (_, i) => pdu.readUInt16BE(2 + i * 2));
  return [];
}
