# Roadmap

| Fase | Entrega | Status |
|---|---|---|
| F0 | Monorepo, contratos, schema, registry, regras (AGENTS.md) | ✅ |
| F1 | Engine headless + componentes básicos + teste de partida com selo + variante por manifesto | ✅ |
| F1.5 | Modbus TCP (servidor, adapter, CLI) | ✅ |
| F2 | `apps/web`: bancada SVG genérica, engine em Web Worker, mobile, ficha ⓘ, placa/trilhos, editor de CLP, localStorage + import/export (v1 e v0.5) | ✅ |
| F2.1 | Rotas de fio ortogonais, multi-seleção/copiar, IndexedDB, PWA offline, editor Ladder gráfico com monitoração online por contato | ⏳ |
| F3 | Tempo virtual (scheduler): TON/TOF, relé temporizador, disparo térmico por tempo | ⏳ |
| F4 | Migrar os 23 componentes do protótipo 0.5 + importador v0.5 | ✅ |
| F5 | CLP genérico: I/O, IR comum, Ladder + Structured Text, TON/TOF, tempo virtual | ✅ |
| F5.5 | **Blocos Ladder/ST**: TP, CTU/CTD/CTUD, bordas P/N (R_TRIG/F_TRIG), ADD/SUB/MUL/DIV/LIMIT/SCALE, PID; editor Ladder por toque com paleta e monitoração online — ver [PLC.md](PLC.md#blocos) | ✅ |
| F5.1 | Modbus: mapa do CLP por manifesto, Unit IDs, AI bruto/float, MW, bridge WebSocket, painel na UI | ✅ |
| F5.2 | **IHM**: módulo de telas de operação em janela separada, falando Modbus com o CLP — ver abaixo | ✅ |
| F5.3 | **Exportar esquema elétrico**: diagrama do quadro montado (comando e potência) em SVG e PDF (impressão); DXF, folha do CLP e multi-folhas pendentes — ver abaixo | 🟡 SVG/PDF entregues |
| F5.4 | **Módulos de expansão de I/O**: DI8/DI16/DO8/AI4/AQ2 acoplados à CPU, saídas analógicas AQ e indicador analógico — ver abaixo | ✅ |
| F6 | Analógico: 0–10 V e 4–20 mA com validade NAMUR ✅ · escalonamento (SCALE) e saídas analógicas ✅ · contadores ✅ · REAL em memória (MD), processos simulados (tanque, forno) | ⏳ |
| F7 | Arduino Uno (AVR8js + firmware HEX) | ⏳ |
| F8 | C#, FBD/SFC, IHM, processos, PWA/Tauri | ⏳ |

## Entregue: módulo IHM (F5.2) — uso em [HMI.md](HMI.md)

Pedido: uma IHM que abra em **janela separada** e converse com o CLP **via Modbus**, como uma IHM real.

Desenho inicial:
- **Janela própria**: `apps/web` abre `#hmi` numa nova janela (`window.open`) ou roda como app separado (`apps/hmi`). Dá para usar em outro monitor ou no celular.
- **Comunicação por Modbus de verdade**: o navegador não abre TCP, então a IHM fala com o bridge local por WebSocket, que faz as requisições Modbus TCP (FC 01–06/15/16). Assim a mesma IHM conversa com o CLP simulado (bridge ou headless) **ou com um CLP real** na rede.
- **Telas declarativas** (JSON, como os manifestos): botões (coil/M), lâmpadas (DI/coil), displays numéricos (IR/HR, INT16/FLOAT32 com escala e unidade), entrada de setpoint (HR/MW), barras/gauges, alarmes por bit, várias telas com navegação.
- **Editor visual** das telas na própria interface e polling configurável por tag (Unit ID, tabela, endereço, tipo, ordem de words).
- **Salvo no projeto** (`project.hmi`), exportável junto do projeto.

## Na fila: exportar esquema elétrico (F5.3)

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
