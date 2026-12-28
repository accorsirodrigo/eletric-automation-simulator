# QuadroLab 1.0 (alpha)

Prototipagem e simulação de quadros elétricos e automação, **local-first**.
Cada componente é um **manifesto JSON**: a UI e a engine não conhecem "relé" ou "contator", só comportamentos primitivos.

> Produto didático/virtual. Simulação **lógica** (não calcula corrente/impedância). Limites de corrente entram só como **orçamento declarado** nos manifestos (consumo × capacidade), não como cálculo elétrico. Não é ECAD certificado nem sistema de segurança.

**Versão publicada:** https://accorsirodrigo.github.io/eletric-automation-simulator/ (atualizada a cada merge na `main`).

## O que já faz

| Área | Recursos |
|---|---|
| Bancada | Placa com trilhos, fios, simulação ao vivo (selo, curto, oscilação, tensão errada, sobretensão em entrada, polaridade invertida, sobrecarga declarada), trifásico com sentido de giro, ficha ⓘ de cada componente, menu de componentes com busca e seções recolhíveis, funciona no celular |
| Compartilhar | Botão **Compartilhar** copia um link que contém o projeto inteiro (fios, posições, programas de CLP, firmware), comprimido no próprio endereço: nada vai para servidor. O link é uma foto do momento; depois de alterar, copie outro. Projetos com firmware geram links longos, que alguns apps de mensagem cortam (use **Exportar**) |
| Edição da bancada | Fios curvos ou **ortogonais** (botão ∿/⌐ na placa ou por fio no painel), rota automática que contorna os componentes e trechos ajustáveis arrastando as alças. **Multi-seleção** (Shift+arrastar no fundo, Ctrl/Shift+clique, ou o modo ⬚ no celular), mover e excluir em grupo, **copiar/colar/duplicar** (Ctrl+C / Ctrl+V / Ctrl+D ou botões no painel) com tags renumeradas e fios internos; desfazer/refazer em tudo |
| Componentes | 23 tipos do protótipo 0.5 + módulos de expansão do CLP, indicadores analógicos e o conjunto de bomba d'água 220 Vca (bomba submersa, caixa com boia eletrônica e relé de sobrecarga com ajuste de corrente). Cada um é um manifesto JSON |
| CLP | Ladder (editor gráfico por toque, com monitoração online) e Structured Text. Editor com zoom, tela cheia e opção de abrir numa janela própria. TON/TOF/TP, contadores CTU/CTD/CTUD, bordas P/N, ADD/SUB/MUL/DIV/LIMIT/SCALE, PID, memórias REAL (MD, float32), analógicas 0–10 V / 4–20 mA, saídas AQ e módulos de expansão (DI8, DI16, DO8, AI4, AQ2). Ver [docs/PLC.md](docs/PLC.md) |
| Processos simulados | Tanque (bomba/válvula on-off ou válvula proporcional 4–20 mA, chaves de nível, transmissor 4–20 mA, transbordo/vazio) e forno (resistência por SSR ou 0–10 V, termostato, transmissor 0–300 °C), integrados no tempo virtual para fechar malhas PID na bancada (exemplos `processo-tanque-pid-nivel` e `processo-forno-pid`). Ver [docs/COMPONENT-SDK.md](docs/COMPONENT-SDK.md#processos-simulados) |
| Modbus TCP | Mapa padrão do CLP por manifesto, Unit ID por equipamento, bridge para a interface web, modo headless. Ver [docs/MODBUS.md](docs/MODBUS.md) |
| IHM | Telas de operação em janela separada, falando Modbus com o CLP, com editor visual e gerador a partir do mapa. Ver [docs/HMI.md](docs/HMI.md) |
| Esquema elétrico | Exporta o quadro montado em folhas A3 (botões **Esquema** = SVG por folha, **PDF** = impressão de todas as folhas, **DXF** = AutoCAD 2000 em mm). Circuitos de potência e comando com quebra automática de folhas, referências cruzadas `folha.coluna` (bobina ↔ contatos, redes que continuam em outra folha), folha de I/O de cada CLP (CPU + módulos, endereço global e o que está ligado em cada borne), lista de materiais e de fios, carimbo com projeto, data e folha n/N |
| Temporização | Relés temporizadores 24 Vcc com retardo na energização (TON) e na desenergização (TOF) e relé pisca-pisca (cíclico), com ajuste de tempo e contagem na face; relé térmico que desarma sozinho após o tempo de sobrecarga, com rearme manual (exemplo `partida-temporizada-termico`). Tudo em tempo virtual, que segue a velocidade da simulação |
| Eletrônica de interface | Fonte 5 V, módulo relé 5 V, relé de interface 24 V, optoacopladores 24↔5 V e driver ULN2003: ponte entre lógica de 5 V e o comando de 24 V (exemplo `eletronica-interface-5v-24v`). Regras na engine: sobretensão em entrada (`inputVoltage`), LED/opto com polaridade (`polarized`) e orçamento de corrente declarativo (`currentMa`/`maxCurrentMa` → falha `overload`, exemplo `orcamento-corrente`). Ver [regras elétricas](docs/COMPONENT-SDK.md#regras-elétricas-f70). LED 5 V com resistor e módulo relé ativo em nível baixo |
| Arduino Uno | ATmega328P emulado (avr8js, em tempo virtual): carregue o firmware compilado (`.hex`, `.bin` ou `.elf`; na Arduino IDE, *Sketch → Exportar binário compilado*) em **Firmware · Serial** na face da placa; monitor serial, pinos na rede elétrica (HIGH = 5 V, LOW = GND, pull-up interno, ADC 0–5 V, PWM como duty), avisos de sobretensão, pino flutuante e 20 mA por pino. O firmware roda isolado ([ADR 0011](docs/adr/0011-firmware-como-dado-em-emulador.md)); ficha em [components/arduino-uno](components/arduino-uno/docs.md) e sketches de exemplo em [packages/mcu/fixtures](packages/mcu/fixtures) |
| Projetos e offline | Vários projetos salvos no navegador (IndexedDB): abrir, renomear, duplicar, excluir (botão **Projetos**). Funciona **offline** depois da primeira visita e pode ser **instalado como app** (PWA) || SCADA em Rust | Exemplo de cliente Modbus com interface (egui) em [clients/rust-scada](clients/rust-scada) |
| SCADA em Rust | Exemplo de cliente Modbus com interface (egui) em [clients/rust-scada](clients/rust-scada) |

## Começando

```bash
npm install
npm run dev            # interface web em http://localhost:5173
npm run build          # gera apps/web/dist (site estático: GitHub Pages, Cloudflare Pages, Vercel…)
npm run preview        # serve o build localmente
npm run check          # typecheck + valida manifestos/projetos + testes (rode antes de abrir PR)
npm run import:v05 -- quadro-lab-projeto.json   # converte projeto salvo no protótipo 0.5
npx tsx scripts/bench-mcu.ts 3000               # desempenho do emulador do Arduino (MHz efetivos, × tempo real)
```

**Offline e instalação:** abra o site uma vez (ex.: <https://accorsirodrigo.github.io/eletric-automation-simulator/>) e ele passa a funcionar sem internet. Para instalar como app, use **⤓ Instalar** na barra (quando o navegador oferecer) ou "Instalar app"/"Adicionar à tela inicial" no menu do navegador. Quando sair versão nova, aparece **Nova versão disponível — Recarregar**. O service worker só é registrado no build (`npm run build` + `npm run preview`), não no `npm run dev`.

**Projetos salvos:** cada projeto alterado entra na lista **Projetos**, salvo automaticamente neste navegador (IndexedDB; se indisponível, `localStorage`). Exemplos e "Novo" só entram na lista quando você os altera; **Abrir** (arquivo) salva na hora. O autosave único das versões anteriores é migrado sozinho na primeira abertura. Para outro computador, use **Exportar**.

**Componente novo:** cada um é uma pasta em `components/` com `manifest.json` + `docs.md` ([docs/COMPONENT-SDK.md](docs/COMPONENT-SDK.md)). No Claude Code, a skill `novo-componente` (em `.claude/skills/`) guia a criação de componentes físicos (sinaleiros, botões, contatores, sensores…) por entrevista e já testa o resultado.

### Modbus (SCADA, IHM, software próprio)

```bash
npm run bridge                                   # Modbus TCP em 127.0.0.1:5020 ligado à interface web
npm run bridge -- --host 0.0.0.0                 # aceita SCADA de outra máquina (libere a porta no firewall)
npm run bridge -- --port 502                     # porta padrão Modbus (pode exigir administrador)
npm run bridge -- --allow-origin https://accorsirodrigo.github.io   # usar a versão publicada com o bridge local
npm run modbus -- run <projeto.json> [--host 0.0.0.0]              # CLP no terminal, sem navegador
npm run modbus:demo:clp                          # idem, com o exemplo de CLP em ST
```

Com o `bridge`: na interface, clique em **Modbus → Conectar** e depois em **▶ Simular**. Sem uma aba conectada ou com a simulação parada, o Modbus responde com a exceção 0x0B. A versão publicada só conecta no bridge com `--allow-origin`. Se o navegador pedir acesso à rede local, permita.

Mapa padrão do CLP (Unit 1, endereços base 0):

| Área | Modbus |
|---|---|
| Entradas I | discrete inputs 0+ |
| Saídas Q | coils 0+ (só leitura) |
| Memórias M (comandos do SCADA) | coils 100+ |
| Words MW (setpoints) | holding registers 0+ |
| Memórias REAL MD (setpoints/ganhos com decimais) | holding registers 100+ (float32, leitura/escrita) |
| AI | input registers 0+ (bruto 0–27648) e 100+ (float32) |
| Tempo decorrido dos temporizadores | input registers 200+ (uint32 ms) |
| AQ | input registers 300+ (float32) |
| Valor dos contadores (CV) | input registers 400+ (int16) |
| PID (SP, PV, saída) | input registers 500+ (float32, 6 registradores por malha) |

Com módulos de expansão, as áreas crescem na mesma ordem dos endereços do programa. Detalhes em [docs/MODBUS.md](docs/MODBUS.md).

### SCADA de exemplo em Rust

```bash
cd clients/rust-scada
cargo run --release -- 127.0.0.1 5020 1    # abre a interface já conectada
cargo run --example probe                  # teste sem interface: imprime um ciclo de leitura
```

## Estrutura

```
apps/
  web/       interface (Vite + React); engine roda num Web Worker; projetos em IndexedDB (src/persistence), PWA (pwa/, public/)
packages/
  core/      contratos TS, schema do manifesto, registry, formato de projeto (sem UI, sem Node)
  engine/    simulação headless (roda em Node, Web Worker, bridge) + tempo virtual
  plc/       CLP: IR comum, compiladores Ladder e ST, runtime de varredura
  modbus/    mapa e modelo Modbus (portáveis) + servidor TCP, bridge WebSocket e CLI (Node)
  hmi/       IHM: tags, planejamento de leituras e gerador de telas
clients/
  rust-scada/  SCADA de exemplo em Rust (egui + tokio-modbus), fora dos workspaces npm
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
4. [docs/PLC.md](docs/PLC.md), [docs/MODBUS.md](docs/MODBUS.md) e [docs/HMI.md](docs/HMI.md)
5. [docs/ROADMAP.md](docs/ROADMAP.md) e [docs/adr/](docs/adr/)
6. [QUADROLAB-1.0-HANDOFF.md](QUADROLAB-1.0-HANDOFF.md) — contexto vindo do protótipo
