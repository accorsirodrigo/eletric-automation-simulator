# CLP genérico 24 Vcc (4 DI / 4 DO / 2 AI)

Controlador lógico programável. Lê as entradas, executa as redes Ladder e atualiza as saídas virtuais.

**Uso:** Comandar contatores, sinalizações e alarmes por lógica programada.

| Bornes | Função | Comportamento |
|---|---|---|
| L+ | Alimentação positiva | Recebe +24 V da fonte virtual. |
| M | Comum de alimentação | Referência 0 V da fonte. |
| I0 / I1 / I2 / I3 | Entradas digitais | Cada entrada lê 1 quando recebe +24 V e o CLP está alimentado. |
| AI0 | Entrada analógica · tensão | Recebe sinal virtual de 0–10 V; use o simulador SV. |
| AI1 | Entrada analógica · corrente | Recebe sinal virtual de 4–20 mA; use o simulador SI. |
| Q0 / Q1 / Q2 / Q3 | Saídas digitais | Cada saída fornece +24 V quando sua bobina Ladder é verdadeira e o CLP está energizado. |

**Estados**

- `powered` (boolean, calculado pela engine) — Alimentado
- `run` (boolean, toggle) — RUN

> As saídas deste modelo são digitais, do tipo positivo virtual (+24 V). AI0 e AI1 possuem faixas fixas. M é o comum da alimentação, não uma memória Ladder.
> Programável em Ladder ou Structured Text (ver docs/PLC.md). Varredura a cada 10 ms de tempo virtual. Memórias M0–M7, words INT16 MW0–MW15, memórias REAL (float32) MD0–MD15 e temporizadores T0–T3 (TON/TOF/TP), contadores C0–C7 (CTU/CTD/CTUD) e malhas PID0–PID1. Mapa Modbus padrão em docs/MODBUS.md (MD0–MD15 como float32 nos holding registers 100–131, 40101–40132). Perder a alimentação zera a memória; RUN desligado (STOP) desliga as saídas e mantém a memória.

**Regras elétricas:** entradas de 24 V (`inputVoltage`): + acima de 24 V gera `input-overvoltage` e a entrada lê 0. Saídas de até 500 mA cada (`outputMaxCurrentMa`). Entra no orçamento de corrente (docs/COMPONENT-SDK.md): passar do limite gera a falha `overload` (só aviso, nada desliga).

_Origem: protótipo v0.5, tipo `plc`. Modelo lógico/didático; em equipamentos reais a identificação dos bornes varia por fabricante._

**Módulos de expansão:** aceita até 8 módulos no barramento (DI8, DI16, DO8, AI4, AQ2). Os endereços continuam a numeração da CPU na ordem dos slots: com um DI8 no slot 1, as entradas vão de I0–I3 (CPU) a I4–I11 (módulo). Saídas analógicas AQ aparecem no Modbus como float32 a partir do input register 300.
