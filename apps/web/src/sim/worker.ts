/// <reference lib="webworker" />
/**
 * Roda a engine fora da thread de UI. O tempo virtual acompanha o relógio real × velocidade.
 * Publica um frame quando algo muda (e no máximo a cada ~50 ms para o relógio/monitor do CLP).
 * Opcionalmente conecta no bridge Modbus local (WebSocket) e mantém a imagem de endereços atualizada.
 */
import { Simulation } from '@quadrolab/engine';
import {
  BRIDGE_PROTOCOL_VERSION,
  SimulationModbusModel,
  applyForwardedWrite,
  buildModbusLayout,
  type BridgeToBrowser,
  type BrowserToBridge,
} from '@quadrolab/modbus';
import { registry } from '../catalog';
import type { BridgeStatus, Frame, FromWorker, ToWorker } from './protocol';
import { bridgeUnreachableMessage } from './bridge-hint';

let sim: Simulation | undefined;
let modbus: SimulationModbusModel | undefined;
let projectName = '';
let timer: ReturnType<typeof setInterval> | undefined;
let speed = 1;
let lastTick = 0;
let dirty = false;
let lastPost = 0;

const post = (msg: FromWorker) => postMessage(msg);

function frame(): Frame {
  const s = sim!;
  return {
    time: s.time,
    states: s.snapshot(),
    potentials: s.allPotentials(),
    faults: s.lastResult.faults,
    plc: Object.fromEntries(s.plcComponents().map((id) => [id, s.plcMemory(id)])),
    mcu: Object.fromEntries(s.mcuComponents().map((id) => [id, s.mcuStatus(id)])),
    serial: Object.fromEntries(s.mcuComponents().flatMap((id) => {
      const text = s.mcuSerialTake(id);
      return text ? [[id, text]] : [];
    })),
  };
}

function publish(force = false) {
  const now = performance.now();
  // mudanças publicam em até ~30 ms; sem mudanças, a cada 50 ms (temporizadores mudam o tempo decorrido a cada tick)
  if (!sim || (!force && now - lastPost < (dirty ? 30 : 50))) return;
  dirty = false;
  lastPost = now;
  post({ t: 'frame', frame: frame() });
  sendImage();
}

function stop() {
  if (timer) clearInterval(timer);
  timer = undefined;
  sim = undefined;
  modbus = undefined;
  sendImage();
}

/* ------------------------------ bridge Modbus ------------------------------ */

let ws: WebSocket | undefined;
let bridgeUrl: string | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;
let lastImage = '';
let status: BridgeStatus = { state: 'off' };

function setStatus(s: Partial<BridgeStatus>) {
  status = { ...status, ...s };
  post({ t: 'bridge', status });
}

function wsSend(m: BrowserToBridge) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
}

function sendImage(force = false) {
  if (ws?.readyState !== WebSocket.OPEN) return;
  const json = JSON.stringify({ t: 'image', image: modbus ? modbus.image() : null } satisfies BrowserToBridge);
  if (!force && json === lastImage) return;
  lastImage = json;
  ws.send(json);
}

function sendMap() {
  if (!modbus) return;
  const l = modbus.layout;
  wsSend({
    t: 'map',
    project: projectName,
    units: l.units,
    entries: l.entries.map(({ unit, table, address, type, access, name }) => ({ unit, table, address, type, access, name })),
  });
}

function connectBridge(url: string) {
  if (retry) clearTimeout(retry);
  ws?.close();
  bridgeUrl = url;
  setStatus({ state: 'connecting', url, message: undefined });
  let socket: WebSocket;
  try {
    socket = new WebSocket(url);
  } catch (e) {
    setStatus({ state: 'error', message: (e as Error).message });
    return;
  }
  ws = socket;
  socket.onopen = () => {
    wsSend({ t: 'hello', protocol: BRIDGE_PROTOCOL_VERSION, project: projectName });
    sendMap();
    sendImage(true);
  };
  socket.onmessage = (ev) => {
    const m = JSON.parse(String(ev.data)) as BridgeToBrowser;
    if (m.t === 'welcome') setStatus({ state: 'connected', modbus: m.modbus, message: undefined });
    else if (m.t === 'clients') setStatus({ clients: m.count, lastClient: m.last });
    else if (m.t === 'replaced') {
      bridgeUrl = null;
      setStatus({ state: 'off', message: 'Outra aba assumiu o bridge.' });
    } else if (m.t === 'write') {
      try {
        if (!modbus) throw new Error('simulação parada');
        applyForwardedWrite(modbus, m.write);
        dirty = true;
        publish(true);
      } catch (e) {
        wsSend({ t: 'write-error', write: m.write, message: (e as Error).message });
        sendImage(true); // desfaz o valor otimista no bridge
      }
    }
  };
  socket.onclose = () => {
    if (ws !== socket) return;
    ws = undefined;
    lastImage = '';
    if (bridgeUrl) {
      setStatus({ state: 'error', clients: 0, message: `${bridgeUnreachableMessage()} Tentando de novo…` });
      retry = setTimeout(() => bridgeUrl && connectBridge(bridgeUrl), 2000);
    } else setStatus({ state: 'off', clients: 0 });
  };
}

function disconnectBridge() {
  bridgeUrl = null;
  if (retry) clearTimeout(retry);
  ws?.close();
  ws = undefined;
  setStatus({ state: 'off', clients: 0, message: undefined });
}

/* ------------------------------ mensagens da UI ------------------------------ */

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const msg = e.data;
  try {
    switch (msg.t) {
      case 'start': {
        if (timer) clearInterval(timer);
        speed = msg.speed;
        projectName = msg.project.name;
        sim = new Simulation(registry, structuredClone(msg.project));
        sim.onChange(() => (dirty = true));
        const layout = buildModbusLayout(msg.project, registry);
        modbus = layout.issues.length ? undefined : new SimulationModbusModel(sim, layout);
        if (layout.issues.length) post({ t: 'error', message: `Modbus desativado: ${layout.issues[0]}`, fatal: false });
        lastTick = performance.now();
        timer = setInterval(() => {
          if (!sim) return;
          const now = performance.now();
          const dt = Math.min(now - lastTick, 250) * speed; // evita salto enorme se a aba dormir
          lastTick = now;
          sim.advance(dt);
          publish();
        }, 10);
        sendMap();
        publish(true);
        break;
      }
      case 'stop':
        stop();
        break;
      case 'set':
        sim?.setState(msg.component, msg.state, msg.value);
        publish(true);
        break;
      case 'program':
        sim?.setProgram(msg.component, msg.program);
        publish(true);
        break;
      case 'speed':
        speed = msg.speed;
        break;
      case 'firmware':
        sim?.setFirmware(msg.component, msg.firmware);
        publish(true);
        break;
      case 'serial':
        sim?.mcuSerialWrite(msg.component, msg.text);
        break;
      case 'bridge':
        if (msg.url) connectBridge(msg.url);
        else disconnectBridge();
        break;
    }
  } catch (err) {
    post({ t: 'error', message: (err as Error).message, fatal: msg.t === 'start' });
    if (msg.t === 'start') stop();
  }
};
