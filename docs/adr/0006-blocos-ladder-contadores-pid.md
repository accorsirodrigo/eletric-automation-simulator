# ADR 0006 — Blocos Ladder: temporizador TP, contadores, bordas, matemática e PID

## Contexto
O Ladder só tinha contatos NA/NF/comparação e saídas bobina/set/reset/TON/TOF/MOVE. Um projeto de automação real precisa de pulso, contagem, detecção de borda, cálculo/escala de analógicas e malha PID — sem quebrar programas existentes nem a regra de que engine e UI não conhecem tipos de componente.

## Decisão
- **Mesma IR para Ladder e ST.** Novos `Stmt`: `counter` (CTU/CTD/CTUD), `trig` (R_TRIG/F_TRIG; o contato P/N do Ladder vira um `trig` emitido antes da rede) e `pid`. Novas expressões: `trigQ`, `ctrQd`, `cv`, `pidOut` e `fn` (min/max/limit/abs). `timer` ganha `kind: 'tp'` e `pt` vira expressão (PT por MW). MOVE/ADD/SUB/MUL/DIV/LIMIT/SCALE **não** criaram Stmt: compilam para `if(cond) assignNum/assignAq` com `bin`/`fn` — a rede é o EN.
- **Áreas de memória declaradas no manifesto**, como `timers`: `counters` (C0..Cn, bit = Q/QU, `Cx.CV` numérico) e `pidLoops` (PID0..PIDn, `PIDx.OUT`). Opcionais (ausente = 0) para não invalidar manifestos de terceiros. Detectores de borda não ocupam área: são estado interno do programa (no ST, nome livre declarado em `VAR`). Alternativa descartada: identificar o PID pela saída (AQ0) — impedia monitorar/expor no Modbus por instância e misturava estado com destino.
- **Operandos** no Ladder (`LadderOperand = number | string`): constante ou endereço legível (`AIx`, `MWx`, `AQx`, `Tx.ET`, `Cx.CV`, `PIDx.OUT`). O mesmo resolvedor (`AddressChecker.numeric`) serve Ladder e ST (`T0.ET` já era sintaxe ST).
- **`LadderOutput` virou união discriminada** por `kind`. O JSON das saídas antigas não mudou; `presetMs` continua opcional no tipo (o compilador acusa a falta).
- **Contadores e bordas seguem o IEC**: memória de borda começa em 0; CTUD com prioridade R > LD > contagem; CV INT16 saturado.
- **PID determinístico em tempo virtual**: posicional, amostrado pela soma dos `dt` de varredura (`sampleMs`), derivada na medição, anti-windup por integrador limitado, manual com rastreio (bumpless), EN falso congela, PV inválido mantém a saída. Ação reversa por padrão; `invert` = ação direta.
- **Modbus**: áreas opcionais `counterValue` (IR 400, INT16) e `pidFloat` (IR 500, SP/PV/OUT float32) no mapa do CLP, sem sobrepor as existentes.
- **Unicidade**: `checkInstanceUniqueness` generaliza a regra dos temporizadores para contadores, PID e detectores de borda.

## Consequências
- Programas e projetos existentes compilam e rodam igual (testes antigos inalterados). O CLP genérico passa a 1.2.0 (`counters: 8`, `pidLoops: 2`).
- `PlcRuntime.load()` (aplicar online) mantém CV dos contadores e zera temporizadores, bordas e estado do PID.
- No Ladder, entradas extras dos contadores (R, LD, CD) e o manual do PID são bits por endereço, não sub-redes; lógica mais complexa passa por uma memória M. Caixas com vários pinos booleanos ficam para uma evolução do editor.
- `ladderToSt` foi para `@quadrolab/plc` e é testado por equivalência (mesma trajetória de memória em 400 varreduras aleatórias).
