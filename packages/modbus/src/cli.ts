/**
 * QuadroLab Modbus TCP
 *
 *   bridge                 liga a interface web ao Modbus (a simulação roda no navegador)
 *   run <projeto.json>     roda o projeto sem interface (headless) e expõe no Modbus
 *
 * Opções: --port 5020  --host 127.0.0.1  --ws-port 5021  --components ./components  -v
 *         --allow-origin <url>   (bridge) aceita a interface publicada fora do localhost; pode repetir
 *   npm run bridge
 *   npm run bridge -- --allow-origin https://accorsirodrigo.github.io
 *   npm run modbus -- run examples/clp-st-partida-alarme.project.json --host 0.0.0.0
 */
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createRegistryFromDir, loadProjectFile } from '@quadrolab/core/node';
import { Simulation } from '@quadrolab/engine';
import { buildModbusLayout, notation, SimulationModbusModel, BRIDGE_MODBUS_PORT, BRIDGE_WS_PORT, type ModbusLayout } from './index';
import { ModbusBridge, ModbusTcpServer } from './node';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    port: { type: 'string', default: String(BRIDGE_MODBUS_PORT) },
    host: { type: 'string', default: '127.0.0.1' },
    'ws-port': { type: 'string', default: String(BRIDGE_WS_PORT) },
    'allow-origin': { type: 'string', multiple: true, default: [] },
    components: { type: 'string', default: 'components' },
    verbose: { type: 'boolean', short: 'v', default: false },
  },
});

const [command, projectPath] = positionals;

function printMap(layout: ModbusLayout) {
  for (const u of layout.units) {
    console.log(`\nUnit ID ${u.unit} — ${u.name}${u.unit === layout.defaultUnit ? '  (também responde em 0 e 255)' : ''}`);
    console.table(
      layout.entries
        .filter((e) => e.unit === u.unit)
        .map((e) => ({
          tabela: e.table,
          endereco: e.address,
          notacao: notation(e.table, e.address),
          tipo: e.type,
          acesso: e.access === 'rw' ? 'L/E' : 'L',
          nome: e.name,
          obs: e.description ?? '',
        })),
    );
  }
  console.log(`Ordem das words em 32 bits: ${layout.wordOrder}. Endereços base 0 no protocolo; "notacao" = convenção 1-based de SCADA/IHM.`);
}

async function runHeadless(path: string) {
  const registry = createRegistryFromDir(resolve(values.components));
  const project = loadProjectFile(path);
  const sim = new Simulation(registry, project);
  const layout = buildModbusLayout(project, registry);
  if (!layout.units.length) {
    console.error(`"${project.name}" não tem CLP com Modbus nem "modbus.bindings".`);
    process.exit(1);
  }
  const model = new SimulationModbusModel(sim, layout);
  const server = new ModbusTcpServer(model, {
    host: values.host,
    port: Number(values.port),
    onConnections: (n, remote) => console.log(`[modbus] ${n} cliente(s) (${remote})`),
    onRequest: (r) => {
      if (values.verbose || r.exception) console.log(`[req] ${r.remote} unit=${r.unitId} fc=${r.functionCode}${r.exception ? ` EXC=0x${r.exception.toString(16)} ${r.message ?? ''}` : ''}`);
    },
  });
  sim.onChange((c) => !c.state.startsWith('@') && console.log(`[sim] ${c.component}.${c.state} = ${String(c.value)} (${c.source})`));

  const addr = await server.listen();
  console.log(`\nQuadroLab Modbus TCP (headless) — "${project.name}" em ${addr.address}:${addr.port}`);
  printMap(layout);
  console.log('Ctrl+C para sair.\n');

  // tempo virtual acompanha o relógio real (ciclo de varredura dos CLPs)
  let last = Date.now();
  const clock = setInterval(() => {
    const now = Date.now();
    sim.advance(now - last);
    last = now;
  }, 10);
  const shutdown = async () => {
    clearInterval(clock);
    await server.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

async function runBridge() {
  let bridge: ModbusBridge;
  try {
    bridge = new ModbusBridge({
      modbusHost: values.host,
      modbusPort: Number(values.port),
      wsPort: Number(values['ws-port']),
      allowedOrigins: values['allow-origin'],
      log: (l) => console.log(l),
    });
  } catch (e) {
    console.error((e as Error).message); // ex.: --allow-origin inválido
    process.exit(1);
  }
  const a = await bridge.start();
  console.log(`\nQuadroLab Modbus bridge`);
  console.log(`  Modbus TCP para o seu software:  ${a.modbus.host}:${a.modbus.port}`);
  console.log(`  WebSocket para a interface web:  ws://${a.ws.host}:${a.ws.port}`);
  console.log(`  Interface aceita de:             localhost${bridge.allowedOrigins.map((o) => `, ${o}`).join('')}`);
  console.log(`\nNa interface: botão "Modbus" → Conectar. Depois ▶ Simular.`);
  console.log(`Sem aba conectada ou com a simulação parada, o Modbus responde exceção 0x0B.\nCtrl+C para sair.\n`);
  const shutdown = async () => {
    await bridge.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (command === 'bridge') await runBridge();
else if (command === 'run' && projectPath) await runHeadless(projectPath);
else if (command && command.endsWith('.json')) await runHeadless(command); // compatível com o uso antigo
else {
  console.error('Uso:\n  modbus bridge [--port 5020] [--ws-port 5021] [--host 127.0.0.1] [--allow-origin https://usuario.github.io]\n  modbus run <projeto.json> [--port 5020] [--host 0.0.0.0] [-v]');
  process.exit(1);
}
