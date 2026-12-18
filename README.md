# QuadroLab 1.0 (alpha)

Prototipagem e simulação de quadros elétricos e automação, **local-first**.
Cada componente é um **manifesto JSON**: a UI e a engine não conhecem "relé" ou "contator", só comportamentos primitivos.

> Produto didático/virtual. Simulação **lógica** (não calcula corrente/impedância). Não é ECAD certificado nem sistema de segurança.

## Estado atual (F0/F1)

| Item | Status |
|---|---|
| Monorepo npm workspaces + TypeScript | ✅ |
| `@quadrolab/core` — contratos, JSON Schema, registry, validação de projeto | ✅ |
| `@quadrolab/engine` — engine headless (selo, curto, oscilação, potenciais) | ✅ |
| Sinaleiros vermelho/amarelo como variantes só de manifesto | ✅ |
| Trifásico: fonte 3~, motor com sentido de giro, curto entre fases | ✅ |
| Importador de projetos v0.5 (`npm run import:v05`) | ✅ |
| Variante de relé carregada em runtime sem mudar código | ✅ (teste) |
| `@quadrolab/modbus` — Modbus TCP: mapa padrão do CLP por manifesto, Unit ID por equipamento, bridge para a interface web, modo headless | ✅ |
| `apps/web` — interface web: bancada, fios, simulação ao vivo, editor de CLP (ST/Ladder), mobile | ✅ |
| `@quadrolab/plc` — CLP com Ladder + Structured Text, TON/TOF, analógicas 0–10 V / 4–20 mA, tempo virtual | ✅ |
| Todos os 23 tipos do protótipo 0.5 migrados (incluindo programa Ladder do CLP) | ✅ |

## Começando

```bash
npm install
npm run dev            # interface web em http://localhost:5173
npm run build          # gera apps/web/dist (site estático: Cloudflare Pages, Vercel, GitHub Pages…)
npm run check          # typecheck + valida manifestos/projetos + testes
npm run bridge              # Modbus TCP :5020 ligado à interface web (botão "Modbus" → Conectar)
npm run modbus:demo:clp     # Modbus TCP :5020 sem interface — exemplo de CLP em ST
npm run modbus -- run <projeto.json> [--host 0.0.0.0]
npm run import:v05 -- quadro-lab-projeto.json   # converte projeto salvo no protótipo 0.5
```

Mapa padrão do CLP (Unit 1): I → discrete inputs 0+, Q → coils 0+, M → coils 100+, MW → holding 0+, AI → input 0+ (0–27648) e 100+ (float32). Detalhes em [docs/MODBUS.md](docs/MODBUS.md). IHM em janela separada: [docs/HMI.md](docs/HMI.md). Módulos de expansão (DI/DO/AI/AQ): [docs/PLC.md](docs/PLC.md#módulos-de-expansão). Exemplo de SCADA em Rust: [clients/rust-scada](clients/rust-scada).

## Estrutura

```
apps/
  web/       interface (Vite + React); engine roda num Web Worker
packages/
  core/      contratos TS, schema do manifesto, registry, formato de projeto (sem UI, sem Node)
  engine/    simulação headless (roda em Node, Web Worker, bridge) + tempo virtual
  plc/       CLP: IR comum, compiladores Ladder e ST, runtime de varredura
  modbus/    mapa e modelo Modbus (portáveis) + servidor TCP, bridge WebSocket e CLI (Node)
components/<id>/   manifest.json + docs.md   ← adicionar componente = adicionar pasta
examples/          projetos de exemplo (*.project.json)
schemas/           JSON Schema gerado (para validação no editor)
prototype/         quadro-lab-v05.html original (referência funcional, não editar)
docs/              arquitetura, SDK de componentes, Modbus, ADRs, roadmap
```

## Leitura recomendada

1. [AGENTS.md](AGENTS.md) — regras para quem (humano ou IA) desenvolve aqui
2. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
3. [docs/COMPONENT-SDK.md](docs/COMPONENT-SDK.md)
4. [docs/PLC.md](docs/PLC.md) e [docs/MODBUS.md](docs/MODBUS.md)
5. [docs/ROADMAP.md](docs/ROADMAP.md) e [docs/adr/](docs/adr/)
6. [QUADROLAB-1.0-HANDOFF.md](QUADROLAB-1.0-HANDOFF.md) — contexto vindo do protótipo
