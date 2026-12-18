# Roadmap

| Fase | Entrega | Status |
|---|---|---|
| F0 | Monorepo, contratos, schema, registry, regras (AGENTS.md) | ✅ |
| F1 | Engine headless + componentes básicos + teste de partida com selo + variante por manifesto | ✅ |
| F1.5 | Modbus TCP (servidor, adapter, CLI) | ✅ |
| F2 | `apps/web`: bancada SVG genérica, engine em Web Worker, mobile, ficha ⓘ, placa/trilhos, editor de CLP, localStorage + import/export (v1 e v0.5) | ✅ |
| F2.1 | Rotas de fio ortogonais ✅, multi-seleção/copiar/colar ✅, IndexedDB ✅ (lista de projetos, migração do localStorage — [ADR 0008](adr/0008-indexeddb-e-service-worker.md)), PWA offline ✅ (service worker, manifest, instalação, aviso de versão nova), editor Ladder gráfico com monitoração online ✅ (F5.5) | ✅ |
| F3 | Tempo virtual (scheduler): behavior `timer` (TON/TOF/TP), relés temporizadores TON e TOF, relé térmico com disparo por tempo e rearme manual — ver [ADR 0009](adr/0009-temporizadores-declarativos.md). Relé pisca-pisca (`timer` modo `cycle`) ✅. Pendentes: estrela-triângulo num componente só, curva de disparo por classe | ✅ |
| F4 | Migrar os 23 componentes do protótipo 0.5 + importador v0.5 | ✅ |
| F5 | CLP genérico: I/O, IR comum, Ladder + Structured Text, TON/TOF, tempo virtual | ✅ |
| F5.5 | **Blocos Ladder/ST**: TP, CTU/CTD/CTUD, bordas P/N (R_TRIG/F_TRIG), ADD/SUB/MUL/DIV/LIMIT/SCALE, PID; editor Ladder por toque com paleta e monitoração online — ver [PLC.md](PLC.md#blocos) | ✅ |
| F5.1 | Modbus: mapa do CLP por manifesto, Unit IDs, AI bruto/float, MW, bridge WebSocket, painel na UI | ✅ |
| F5.2 | **IHM**: módulo de telas de operação em janela separada, falando Modbus com o CLP — ver abaixo | ✅ |
| F5.3 | **Exportar esquema elétrico**: diagrama do quadro montado (comando e potência) em folhas A3 — SVG, PDF (impressão) e DXF; folha de I/O do CLP; multi-folhas com referências cruzadas — ver abaixo | ✅ |
| F5.4 | **Módulos de expansão de I/O**: DI8/DI16/DO8/AI4/AQ2 acoplados à CPU, saídas analógicas AQ e indicador analógico — ver abaixo | ✅ |
| F6 | Analógico: 0–10 V e 4–20 mA com validade NAMUR ✅ · escalonamento (SCALE) e saídas analógicas ✅ · contadores ✅ · REAL em memória (MD) ✅ · processos simulados (tanque, forno) por behaviors `process`/`analog-transmitter`/`threshold` ✅ — ver [ADR 0010](adr/0010-processos-simulados.md) | ✅ |
| F7.0 | **Eletrônica de interface**: fonte 5 V, módulo relé 5 V, relé de interface 24 V, optoacopladores 24→5 / 5→24, ULN2003 (manifestos) ✅ · regras novas na engine: `inputVoltage` (sobretensão em entrada), `load.polarized`, orçamento de corrente declarativo (`currentMa`/`maxCurrentMa` → falha `overload`) ✅ — ver abaixo | ✅ (falta só o item 4, que vai com a F7.1) |
| F7.1 | Arduino Uno: emulação AVR (avr8js, MIT) com firmware .hex trazido pelo usuário, GPIO push-pull/pull-up, ADC, PWM como duty, monitor serial ([ADR 0011](adr/0011-firmware-como-dado-em-emulador.md)) ✅ · pendentes: `.hex` dos sketches de exemplo e projeto de exemplo | 🟡 |
| F8 | C#, FBD/SFC, IHM, processos, Tauri (PWA entregue na F2.1) | ⏳ |

## Entregue: módulo IHM (F5.2) — uso em [HMI.md](HMI.md)

Pedido: uma IHM que abra em **janela separada** e converse com o CLP **via Modbus**, como uma IHM real.

Desenho inicial:
- **Janela própria**: `apps/web` abre `#hmi` numa nova janela (`window.open`) ou roda como app separado (`apps/hmi`). Dá para usar em outro monitor ou no celular.
- **Comunicação por Modbus de verdade**: o navegador não abre TCP, então a IHM fala com o bridge local por WebSocket, que faz as requisições Modbus TCP (FC 01–06/15/16). Assim a mesma IHM conversa com o CLP simulado (bridge ou headless) **ou com um CLP real** na rede.
- **Telas declarativas** (JSON, como os manifestos): botões (coil/M), lâmpadas (DI/coil), displays numéricos (IR/HR, INT16/FLOAT32 com escala e unidade), entrada de setpoint (HR/MW), barras/gauges, alarmes por bit, várias telas com navegação.
- **Editor visual** das telas na própria interface e polling configurável por tag (Unit ID, tabela, endereço, tipo, ordem de words).
- **Salvo no projeto** (`project.hmi`), exportável junto do projeto.

## Entregue: exportar esquema elétrico (F5.3)

Decisões:
- **Folhas A3 paisagem em mm** (420×297), com moldura, faixa de 14 colunas numeradas e carimbo (projeto, título da folha, data, autor, revisão, folha n/N). Ordem: circuitos (potência → comando → auxiliar), folhas de I/O dos CLPs, listas.
- **Paginação por colunas**: cada circuito começa numa folha nova e é quebrado a cada 14 trilhas, sem partir um elemento de várias colunas (motor). A altura das linhas se ajusta ao número de níveis do circuito.
- **Referências cruzadas `folha.coluna`** no formato `/2.3`: a bobina lista os contatos que ela comanda (casados por `load.state` ↔ `contact.controlledBy`, então drivers com vários canais funcionam), o contato aponta a bobina, e uma rede que atravessa a quebra termina na borda com `→ 3.1` / `2.14 ←`. Pontos de I/O apontam para a folha do CLP.
- **Folha do CLP** (uma por CPU, continua em outra folha acima de 26 pontos por lado): rack com CPU e módulos por slot e faixas de endereço; régua de entradas e de saídas com borne (símbolo IEC), endereço global, módulo:borne, bornes ligados na mesma rede, descrição (rótulo ou nome do componente), faixa do sinal analógico e referência ao circuito. Pontos livres aparecem como "reserva".
- **Um desenho, vários formatos**: o layout gera primitivas (linha, retângulo, círculo, texto) por camada; SVG e DXF só traduzem. Camadas: MOLDURA, BARRAMENTOS, FIOS, SIMBOLOS, TEXTOS, REFERENCIAS, TABELAS.
- **DXF AutoCAD 2000 (AC1015)**, ASCII, sem biblioteca: R12 seria o mais antigo, mas não declara unidade (`$INSUNITS = 4`, mm, só existe a partir do R2000) nem espessura por entidade. Folhas lado a lado no espaço do modelo, 30 mm entre elas (sem layouts de papel por folha). Texto em Windows-1252 (`$DWGCODEPAGE = ANSI_1252`), setas como `->`. Validado com `ezdxf` (auditoria sem erros) nos exemplos.
- Elementos com um polo solto (canal livre de driver, contato reserva) não entram no circuito; barramentos diferentes no mesmo nível (24 V e 5 V) ganham linhas próprias.

Ficaram para depois: símbolos declarados no manifesto (hoje há a dica `schematic` + símbolos por behavior), layouts de papel no DXF, lista de bornes por régua física, folha com o programa do CLP e o mapa Modbus, numeração de fios no desenho.

### Desenho original

Pedido: a partir do quadro montado na bancada, gerar o **esquema elétrico** para documentação.

Desenho inicial:
- **Símbolos por manifesto**: cada componente ganha, no manifesto, o símbolo IEC 60617 de cada função (bobina A1–A2, contato NA/NF, polo de disjuntor, lâmpada, motor, fonte), com numeração de bornes. A mesma regra dos manifestos: um componente novo traz o próprio símbolo, sem mudar código.
- **Representação desmembrada** (padrão IEC 61082): o relé K1 aparece como bobina num lugar e contatos em outros, com referência cruzada (ex.: `K1 13-14 → /2.3`).
- **Separação automática**: circuito de **comando** (24 Vcc, entre L+ e M) e de **potência** (L1/L2/L3 → motor), detectados pelas redes da engine.
- **Layout automático** em "trilhas" verticais entre os barramentos, com numeração de folhas/colunas, legenda de fios (cores e identificações do projeto) e carimbo (projeto, data, revisão).
- **Formatos**: SVG e PDF (impressão A4/A3) primeiro; DXF para abrir no AutoCAD/QElectroTech depois.
- **Extras**: lista de materiais (BOM) e lista de bornes/fios a partir do mesmo projeto; folha com o programa do CLP e o mapa Modbus.

## Entregue: módulos de expansão (F5.4) — uso em [PLC.md](PLC.md#módulos-de-expansão)

Decisões: endereçamento **contínuo** por área na ordem dos slots (ADR 0005); módulos alimentados pelo barramento da CPU; saídas analógicas em unidade de engenharia. Ficaram para depois: DO a relé (contato seco), AI configurável por canal, CPU com quantidade de I/O definida por instância, e cargas analógicas mais ricas (inversor com velocidade, válvula proporcional).

### Desenho original

Pedido: poder **customizar a quantidade de I/O do CLP** ou adicionar **módulos de expansão** digitais e analógicos.

Hoje já dá para fazer outro CLP só com manifesto (ex.: 16 DI / 16 DO), mas não dá para variar por instância nem expandir.

Desenho inicial:
- **Módulos de expansão como componentes** (`components/`): DI 8/16, DO 8/16 (transistor e relé), AI 4 (0–10 V / 4–20 mA configurável por canal), **AO 2/4 (0–10 V / 4–20 mA)** — saídas analógicas para acionar inversores/válvulas simulados.
- **Acoplamento à CPU**: na bancada, o módulo é "encaixado" num CLP (`expansionOf: "PLC1"`, ordem no barramento). Os endereços continuam a numeração: I8.., Q8.., AI2.., AQ0.. (ou estilo slot `%I1.0`, a decidir).
- **Limites por CPU no manifesto**: máximo de módulos, de pontos e de words (como um CLP real).
- **CPU com I/O configurável** (alternativa simples): parâmetros no projeto (`io: { di: 16, do: 8, ai: 4 }`) dentro dos limites do manifesto, gerando os bornes automaticamente.
- **Engine e programa**: novos behaviors (`analog-output`, consumidores analógicos como inversor/válvula), ST e Ladder enxergam os novos endereços, `MOVE` para AQ.
- **Modbus e IHM**: o mapa do CLP cresce com os módulos (faixas contíguas por área), a IHM e o gerador de telas acompanham.

## Arduino e eletrônica de interface (F7)

Pedido: simular Arduino respeitando os limites de potência (GPIO de 5 V; no ATmega328P, ~20 mA recomendados e 40 mA máximo absoluto por pino, 200 mA no VCC), com a eletrônica de interface para o quadro (optoacoplador, relé, driver).

**Entregue (F7.0, só manifestos):** `power-supply-5vdc`, `relay-module-5v-1ch` (ativo em nível alto), `interface-relay-24vdc-1co` (o "DO a relé" que faltava aos CLPs com saída transistor), `optocoupler-24v-to-5v`, `optocoupler-5v-to-24v` e `driver-uln2003`, com o exemplo `eletronica-interface-5v-24v`. A engine já trata 5 V e 24 V como potenciais diferentes (+5 V no +24 V é curto; GND unido ao M é permitido) e recusa carga ligada na tensão errada (`voltage-mismatch`).

Decisões da avaliação (2026-12):
- **Nada de "Arduino lógico"** (CLP de 5 V renomeado ou subset de C para a IR): engana o aluno e duplica o CLP.
- **A simulação continua lógica.** A corrente não é calculada; os limites entram como **orçamento declarativo** (consumo por carga × capacidade por saída/fonte) e geram a falha `overload`.
- **Local-first.** O usuário traz o `.hex` (Arduino IDE → "Exportar binário compilado"). Compilar via `arduino-cli` pelo bridge local seria só um extra opcional.

**Entregue (F7.0, regras na engine)** — detalhes em [COMPONENT-SDK.md](COMPONENT-SDK.md#regras-elétricas-f70) e [ADR 0007](adr/0007-orcamento-de-corrente-declarativo.md):
1. ✅ `inputVoltage` em entradas (`plc-runtime` e `plc-expansion`): + de fonte acima da nominal → falha `input-overvoltage` e a entrada lê 0. CLP genérico e módulos DI declaram 24 V.
2. ✅ `load.polarized`: LED e opto com polaridade; invertido não liga e gera `reverse-polarity` (optoacopladores).
3. ✅ Orçamento de corrente: `currentMa` nas cargas, `maxCurrentMa` nas fontes e `outputMaxCurrentMa` nas saídas digitais de CLP/módulos → falha `overload` (só aviso), com exemplo `orcamento-corrente`.

Ainda pendente:
4. ✅ Módulo relé ativo em nível baixo (`relay-module-5v-1ch-low`) e pull-up interno, entregues com a F7.1; variante com transistor (`relay-module-5v-1ch-transistor`) para ligar direto no Arduino.
5. Evoluções do orçamento, se fizerem falta: limite em contatos (`contact`, ex.: canal do ULN2003 ~500 mA, contato de relé), consumo próprio do CLP/módulos e corrente das entradas, subtensão em entrada (24 V lendo 5 V como 0).

**Entregue (F7.1, Arduino Uno)** — ver [ADR 0011](adr/0011-firmware-como-dado-em-emulador.md), ficha em `components/arduino-uno` e o behavior `mcu` no [COMPONENT-SDK](COMPONENT-SDK.md#microcontrolador-mcu-f71). Os pré-requisitos abaixo foram cumpridos; o spike rodou em Node num PC (~11× tempo real) — falta medir num celular de entrada. Pendentes: `.hex` dos sketches de exemplo, projeto de exemplo, decisão sobre os 70 mA no IN do `relay-module-5v-1ch` (ver `TRACKING.md`).

Pré-requisitos da F7.1 (Arduino):
1. F7.0 completa (regras entregues; falta o item 4, que nasce junto com o GPIO).
2. ADR "Firmware como dado em emulador isolado": relação com o princípio 2 do AGENTS.md, limite de 32 KB, orçamento de ciclos por `advance`, validação do Intel HEX.
3. Spike de desempenho do avr8js no Web Worker num celular de entrada (Blink e PWM), com meta de pelo menos 0,5× o tempo real.
4. Regras determinísticas: entradas amostradas em quantum fixo (ex.: 0,1 ms), pino flutuante lê 0 com aviso, PWM tratado como valor médio.
5. Fixtures `.hex` versionadas para testes, com o fonte `.ino` junto.

Fora do escopo inicial: bibliotecas de periféricos (LCD, I²C, sensores), outros microcontroladores (ESP32, RP2040) e Modbus RTU pela serial emulada.
