/**
 * Bridge local: servidor Modbus TCP para softwares externos ⇄ WebSocket para a aba do QuadroLab.
 *
 *   SCADA / seu software ──Modbus TCP──▶ bridge ◀──WebSocket──▶ navegador (simulação no Web Worker)
 *
 * A simulação continua no navegador. O bridge guarda a última imagem de endereços para responder
 * leituras na hora e repassa escritas para a aba.
 */
import { WebSocketServer, type WebSocket } from 'ws';
import { ImageDataModel, type ForwardedWrite } from './image-model';
import { BRIDGE_MODBUS_PORT, BRIDGE_PROTOCOL_VERSION, BRIDGE_WS_PORT, type BridgeToBrowser, type BrowserToBridge } from './bridge-protocol';
import { ModbusTcpServer } from './server';
import { ModbusTcpClient } from './client';
import { ModbusException } from './data-model';

export interface ModbusBridgeOptions {
  modbusHost?: string;
  modbusPort?: number;
  wsHost?: string;
  wsPort?: number;
  /**
   * Origens extras permitidas para a aba (além de localhost/127.0.0.1), ex.: o app publicado
   * no GitHub Pages. Aceita a URL completa: só esquema + host + porta são comparados.
   */
  allowedOrigins?: string[];
  log?: (line: string) => void;
}

const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/** "https://user.github.io/repo/" → "https://user.github.io" (o navegador envia só a origem). */
export function normalizeOrigin(value: string): string {
  const v = value.trim();
  try {
    const u = new URL(v);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error();
    return u.origin;
  } catch {
    throw new Error(`origem inválida em --allow-origin: "${value}" (use algo como https://usuario.github.io)`);
  }
}

export class ModbusBridge {
  private readonly model: ImageDataModel;
  private readonly server: ModbusTcpServer;
  private wss?: WebSocketServer;
  private browser?: WebSocket;
  private clients = 0;
  private hmis = new Set<WebSocket>();
  private readonly pool = new Map<string, ModbusTcpClient>();
  private modbusPort = 0;
  private readonly opts: Required<Omit<ModbusBridgeOptions, 'allowedOrigins'>> & { allowedOrigins: string[] };

  constructor(options: ModbusBridgeOptions = {}) {
    this.opts = {
      modbusHost: '127.0.0.1',
      modbusPort: BRIDGE_MODBUS_PORT,
      wsHost: '127.0.0.1',
      wsPort: BRIDGE_WS_PORT,
      log: () => undefined,
      ...options,
      allowedOrigins: (options.allowedOrigins ?? []).map(normalizeOrigin),
    };
    this.model = new ImageDataModel((w) => this.forward(w));
    this.server = new ModbusTcpServer(this.model, {
      host: this.opts.modbusHost,
      port: this.opts.modbusPort,
      onConnections: (count, remote) => {
        this.clients = count;
        this.opts.log(`[modbus] ${count} cliente(s) conectado(s) (${remote})`);
        this.send({ t: 'clients', count, last: remote });
      },
      onRequest: (r) => {
        if (r.exception) this.opts.log(`[modbus] unit ${r.unitId} fc ${r.functionCode} → exceção 0x${r.exception.toString(16).padStart(2, '0')} ${r.message ?? ''}`);
      },
    });
  }

  /** Origens extras aceitas (normalizadas). */
  get allowedOrigins(): readonly string[] {
    return this.opts.allowedOrigins;
  }

  async start(): Promise<{ modbus: { host: string; port: number }; ws: { host: string; port: number } }> {
    const addr = await this.server.listen();
    this.modbusPort = addr.port;
    this.wss = new WebSocketServer({
      host: this.opts.wsHost,
      port: this.opts.wsPort,
      verifyClient: ({ origin }: { origin?: string }) => {
        const ok = !origin || origin === 'null' || LOCAL_ORIGIN.test(origin) || this.opts.allowedOrigins.includes(origin);
        // segurança: uma página qualquer aberta no navegador não pode comandar o CLP pelo bridge
        if (!ok) this.opts.log(`[ws] conexão recusada da origem ${origin}. Para permitir essa página: npm run bridge -- --allow-origin ${origin}`);
        return ok;
      },
    });
    await new Promise<void>((resolve, reject) => {
      this.wss!.once('listening', () => resolve());
      this.wss!.once('error', reject);
    });
    this.wss.on('connection', (ws) => this.accept(ws));
    const wsAddr = this.wss.address() as { address: string; port: number };
    return { modbus: { host: addr.address, port: addr.port }, ws: { host: wsAddr.address, port: wsAddr.port } };
  }

  async stop(): Promise<void> {
    this.browser?.close();
    this.hmis.forEach((h) => h.close());
    this.pool.forEach((c) => c.close());
    await new Promise<void>((r) => (this.wss ? this.wss.close(() => r()) : r()));
    await this.server.close();
  }

  /** Decide o papel pela primeira mensagem: hello com role 'hmi' = IHM; qualquer outra = aba de simulação. */
  private accept(ws: WebSocket) {
    ws.once('message', (data) => {
      let first: BrowserToBridge | undefined;
      try {
        first = JSON.parse(String(data)) as BrowserToBridge;
      } catch {
        /* ignora */
      }
      if (first?.t === 'hello' && first.role === 'hmi') this.attachHmi(ws, first.project);
      else {
        this.attach(ws);
        ws.emit('message', data); // reprocessa a primeira mensagem como aba de simulação
      }
    });
  }

  private attachHmi(ws: WebSocket, project: string) {
    this.hmis.add(ws);
    this.opts.log(`[ihm] janela de IHM conectada${project ? ` ("${project}")` : ''} — ${this.hmis.size} aberta(s)`);
    ws.send(JSON.stringify({ t: 'welcome', protocol: BRIDGE_PROTOCOL_VERSION, modbus: { host: this.opts.modbusHost, port: this.modbusPort } } satisfies BridgeToBrowser));
    ws.on('message', async (data) => {
      let msg: BrowserToBridge;
      try {
        msg = JSON.parse(String(data)) as BrowserToBridge;
      } catch {
        return;
      }
      if (msg.t !== 'mb') return;
      const host = msg.host || '127.0.0.1';
      const port = msg.port || this.modbusPort;
      const key = `${host}:${port}`;
      let client = this.pool.get(key);
      if (!client) this.pool.set(key, (client = new ModbusTcpClient(host, port)));
      let reply: BridgeToBrowser;
      try {
        const data = await client.execute(msg);
        reply = { t: 'mb-result', id: msg.id, data };
      } catch (e) {
        reply = e instanceof ModbusException ? { t: 'mb-result', id: msg.id, exception: e.code } : { t: 'mb-result', id: msg.id, error: (e as Error).message };
      }
      if (ws.readyState === 1) ws.send(JSON.stringify(reply));
    });
    ws.on('close', () => {
      this.hmis.delete(ws);
      this.opts.log(`[ihm] janela de IHM fechada — ${this.hmis.size} aberta(s)`);
    });
  }

  private attach(ws: WebSocket) {
    if (this.browser && this.browser !== ws) {
      this.send({ t: 'replaced' });
      this.browser.close();
      this.opts.log('[ws] nova aba conectada; a anterior foi desconectada');
    }
    this.browser = ws;
    this.model.setImage(null);
    this.send({ t: 'welcome', protocol: BRIDGE_PROTOCOL_VERSION, modbus: { host: this.opts.modbusHost, port: this.opts.modbusPort } });
    this.send({ t: 'clients', count: this.clients });
    ws.on('message', (data) => {
      let msg: BrowserToBridge;
      try {
        msg = JSON.parse(String(data)) as BrowserToBridge;
      } catch {
        return;
      }
      switch (msg.t) {
        case 'hello':
          this.opts.log(`[ws] aba conectada: "${msg.project}"`);
          break;
        case 'image':
          if (this.browser !== ws) return;
          this.model.setImage(msg.image);
          break;
        case 'map':
          this.opts.log(`[ws] simulação "${msg.project}": ${msg.units.map((u) => `unit ${u.unit} = ${u.name}`).join(', ')}`);
          break;
        case 'write-error':
          this.opts.log(`[ws] escrita recusada pela simulação: ${msg.message}`);
          break;
      }
    });
    ws.on('close', () => {
      if (this.browser === ws) {
        this.browser = undefined;
        this.model.setImage(null);
        this.opts.log('[ws] aba desconectada — Modbus responde 0x0B até reconectar');
      }
    });
  }

  private forward(write: ForwardedWrite) {
    this.send({ t: 'write', write });
  }

  private send(msg: BridgeToBrowser) {
    if (this.browser?.readyState === 1) this.browser.send(JSON.stringify(msg));
  }
}
