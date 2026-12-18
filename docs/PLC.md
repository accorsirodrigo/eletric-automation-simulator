# CLP virtual

Pacote `@quadrolab/plc` (sem DOM, sem Node) + behavior `plc-runtime` na engine.

```
Ladder (JSON) ─┐
               ├─▶ IR comum ─▶ PlcRuntime (ciclo de varredura) ◀─▶ engine (I/O elétrico)
ST (texto)  ───┘
```

FBD, SFC e outras linguagens entram como novos compiladores para a mesma IR (`packages/plc/src/ir.ts`).

## Modelo elétrico (`plc-generic-4di4do`)

| Borne | Comportamento |
|---|---|
| L+ / M | Alimentação 24 Vcc. `powered = true` quando L+ está no + e M no − da mesma fonte de 24 V. |
| I0..I3 | Lê 1 quando o borne está no + de uma fonte CC cujo 0 V está no M do CLP (referência comum). Entradas de 24 V (`inputVoltage: 24`): + de fonte acima de 24 V → falha `input-overvoltage` e a entrada lê 0. |
| Q0..Q3 | Saída tipo fonte (PNP): Q = 1 liga o borne ao L+. Limite declarado de 500 mA por saída (`outputMaxCurrentMa`): cargas com `currentMa` alimentadas pela saída acima disso → falha `overload` (só aviso). Ver [regras elétricas](COMPONENT-SDK.md#regras-elétricas-f70). |
| AI0 | 0–10 V. Lê o simulador `analog-source` cujo SIG está no borne e o COM no M. |
| AI1 | 4–20 mA. Fora de 3,6–21 mA → sinal inválido (`null`, NAMUR NE43). Dentro, limitado a 4–20. |

Entrada analógica inválida (sem simulador, COM solto, dois simuladores no mesmo borne, sinal de tipo errado, potencial elétrico no borne) vale `null`: comparações com ela são falsas e `VALID(AIx)` é falso.

Estados do componente: `powered` (calculado) e `run` (toggle RUN/STOP).

| Situação | Saídas | Memória | Varredura |
|---|---|---|---|
| RUN e alimentado | conforme programa | mantida | a cada `scanTimeMs` (10 ms) |
| STOP | desligadas | mantida | parada |
| Sem alimentação | desligadas | **zerada** (partida a frio) | parada |

## Tempo virtual

A engine não usa relógio real. O CLP só executa quando o tempo avança:

```ts
sim.setState('S1', 'pressed', true);
sim.advance(10);              // 1 ciclo de varredura → saídas atualizadas → circuito resolvido
sim.plcMemory('PLC1');        // { bits, words, analog, aout, timers, counters, pids, scans }
```

Cada ciclo: lê entradas da rede atual → executa a IR em ordem (rede a rede, escrita imediata na imagem) → aplica saídas → resolve o circuito se alguma saída mudou. Determinístico: mesma sequência de ações e tempos produz os mesmos eventos.

O CLI headless (`packages/modbus/src/cli.ts`) avança o tempo junto do relógio real.

## Endereços

| Área | Endereços | Leitura | Escrita |
|---|---|---|---|
| Entradas | I0..I3 | ✓ | — |
| Saídas | Q0..Q3 | ✓ | ✓ |
| Memórias | M0..M7 | ✓ | ✓ |
| Temporizadores | T0..T3 (bit = saída Q); `T0.ET` = decorrido em ms | ✓ | via TON/TOF/TP |
| Contadores | C0..C7 (bit = Q / QU); `C0.CV` = valor atual | ✓ | via CTU/CTD/CTUD |
| Malhas PID | PID0..PID1; `PID0.OUT` = saída calculada | ✓ (número) | via bloco PID |
| Words INT16 | MW0..MW15 | ✓ (número) | ✓ (`MW0 := expr;`, MOVE) e via Modbus |
| Memórias REAL (float32) | MD0..MD15 | ✓ (número) | ✓ (`MD0 := expr;`, MOVE, matemática, SCALE, PID) e via Modbus |
| Analógicas | AI0 (V), AI1 (mA) | ✓ (número) | — |
| Saídas analógicas | AQ0.. (com módulo AQ2) | ✓ (número) | ✓ (`AQ0 := expr;`, MOVE) |

Quantidades vêm do manifesto (`memoryBits`, `memoryWords`, `memoryReals`, `timers`, `counters`, `pidLoops`, listas de I/O) — outro CLP com 16 entradas é só outro manifesto. `counters` e `pidLoops` são opcionais (ausente = 0; o editor esconde os blocos).

**Operandos numéricos** (comparações, MOVE, matemática, SCALE, PID, PT/PV de temporizadores e contadores): constante ou `AIx`, `MWx`, `MDx`, `AQx`, `Tx.ET`, `Cx.CV`, `PIDx.OUT`.

### Memórias REAL (MD)

`MDx` guarda números com casas decimais (REAL de 32 bits, IEEE-754), para ganhos, setpoints e grandezas de processo sem escalar por 10/100 numa MW. Destinos MD **não** arredondam nem saturam em INT16: o valor é arredondado para float32 (como no Modbus) e satura em ±3,4·10³⁸. Expressão inválida (sinal ausente, divisão por zero, NaN) não escreve. Escrita externa (Modbus/IHM) aceita só número finito. CLPs sem `memoryReals` continuam iguais; programas existentes não mudam.

```
MD0 := SCALE(AI1, 4, 20, 0, 100);   // nível em % com decimais
PID0(SP := MD1, PV := MD0, KP := MD2, TI := MD3, ..., OUT => AQ0);
```

Em Ladder, `"MD0"` vale como operando e como destino de MOVE/ADD/SUB/MUL/DIV/LIMIT/SCALE e saída do PID.

## Módulos de expansão

O CLP genérico aceita até **8 módulos** no barramento (`expansion.maxModules` no manifesto da CPU). Cada módulo é um componente do quadro (`plc-exp-di8`, `plc-exp-di16`, `plc-exp-do8`, `plc-exp-ai4-v`, `plc-exp-ai4-ma`, `plc-exp-aq2-v`, `plc-exp-aq2-ma`) acoplado a uma CPU pela instância:

```json
{ "id": "SM1", "type": "plc-exp-di8", "expansionOf": "PLC1", "slot": 1 }
```

- **Endereçamento contínuo:** cada área (I, Q, AI, AQ) continua de onde a CPU parou, na ordem dos slots. CPU com I0–I3 + DI8 no slot 1 → I4–I11; DO8 no slot 2 → Q4–Q11; AI4 → a partir de AI2. Sem `slot`, vale a ordem no projeto (depois dos numerados). Trocar o slot renumera; o compilador acusa endereços que deixaram de existir.
- **Barramento:** o módulo é alimentado e comandado pela CPU. O estado `powered` (LED) acompanha a CPU. Entradas digitais leem 1 com o + da fonte cujo 0 V é o M da CPU, como na CPU, com a tensão nominal do **módulo** (`inputVoltage`). Saídas digitais conectam o borne L+ do próprio módulo (alimentação das saídas), com o limite de corrente do módulo (`outputMaxCurrentMa`). Entradas analógicas usam o M da CPU como referência; saídas analógicas usam o M do próprio módulo.
- **Saídas analógicas:** o programa escreve em unidade de engenharia (V ou mA). O sinal é limitado à faixa do módulo; com a CPU fora de RUN a saída vai a 0 (em 4–20 mA isso é falha de sinal para quem lê).
- **Na interface:** um módulo adicionado da biblioteca acopla sozinho na primeira CPU com vaga. O Inspector mostra *Acoplado a*, *Slot* e o endereço global de cada borne; os bornes do módulo na placa exibem o endereço global.
- **Indicador analógico** (`analog-meter-v`, `analog-meter-ma`): mostra o valor de uma AQ (ou de um simulador) ligada em SIG/COM; "—" sem sinal válido.

## Blocos

| Bloco | Ladder (`output.kind`) | ST | Entrada pela rede | Resultado |
|---|---|---|---|---|
| Bobina / Set / Reset | `coil`, `set`, `reset` | `Q0 := ...;` / `IF .. THEN Q0 := TRUE;` | condição | bit Q/M |
| Retardo na energização | `ton` | `T0(IN := .., PT := ..);` | IN | `T0` (Q), `T0.ET` |
| Retardo na desenergização | `tof` | `VAR T0 : TOF; END_VAR` | IN | `T0`, `T0.ET` |
| Pulso | `tp` | `VAR T0 : TP; END_VAR` | IN (borda) | `T0`, `T0.ET` |
| Contador crescente | `ctu` | `C0(CU := .., R := .., PV := ..);` | CU | `C0` (Q = CV ≥ PV), `C0.CV` |
| Contador decrescente | `ctd` | `VAR C0 : CTD; END_VAR` + `CD`, `LD` | CD | `C0` (Q = CV ≤ 0), `C0.CV` |
| Contador crescente/decrescente | `ctud` | `VAR C0 : CTUD; END_VAR` + `CU`, `CD`, `R`, `LD` | CU | `C0` (QU), `C0.QD`, `C0.CV` |
| Borda de subida / descida | contato `p` / `n` | `R_TRIG` / `F_TRIG` (nome livre em VAR) | — | conduz por 1 varredura |
| Mover | `move` | `MW0 := ..;` | EN | MW/AQ |
| Somar, subtrair, multiplicar, dividir | `add`, `sub`, `mul`, `div` | `+ - * /` | EN | MW/AQ |
| Limitar | `limit` | `LIMIT(mn, x, mx)` | EN | MW/AQ |
| Escalar | `scale` | `SCALE(x, inMin, inMax, outMin, outMax)` | EN | MW/AQ |
| PID | `pid` | `PID0(..., OUT => AQ0);` | EN | AQ/MW, `PID0.OUT` |

Também em ST: `MIN(a, b)`, `MAX(a, b)`, `ABS(x)`.

Cada temporizador, contador, malha PID e detector de borda só pode ser chamado em **um** lugar do programa (erro de compilação caso contrário). Destino MW arredonda e satura em INT16; destino AQ guarda o valor em unidade de engenharia. Expressão inválida (sinal analógico ausente, divisão por zero) não escreve: o destino mantém o valor anterior.

### Temporizadores

- **TON**: com IN = 1 conta a partir do ciclo seguinte à borda de subida; Q = 1 quando o decorrido ≥ PT. IN = 0 zera.
- **TOF**: Q = 1 enquanto IN = 1; ao cair IN, Q continua 1 por PT e depois vai a 0.
- **TP**: na borda de subida de IN, Q = 1 por PT, mesmo que IN caia; nova borda durante o pulso é ignorada. Terminado o pulso, ET fica em PT até IN cair (IEC 61131-3). PT = 0 não gera pulso.
- PT (`presetMs`) é constante em ms ou um operando (ex.: `"MW3"` com o tempo em ms, ajustável pelo SCADA).

### Contadores

- Contam **bordas de subida** de CU/CD (a memória de borda começa em 0, como no IEC: entrada já em 1 na 1ª varredura conta).
- **CTU**: R = 1 zera (prioridade); cada borda de CU soma 1. Q = CV ≥ PV.
- **CTD**: LD = 1 carrega PV; cada borda de CD subtrai 1. Q = CV ≤ 0.
- **CTUD**: prioridade R > LD > contagem; bordas de CU e CD na mesma varredura se anulam. QU (bit `C0`) = CV ≥ PV; QD = CV ≤ 0.
- CV é INT16 (satura em −32768..32767). Contadores mantêm CV quando um programa é aplicado online; perder a alimentação zera.
- No Ladder, a condição da rede é CU (CTD: CD). `reset`, `load` e `down` (CD do CTUD) são bits opcionais lidos como contato NA — use uma memória M para lógica mais complexa.

### Bordas

- Contato `p` (`┤P├`) conduz só na varredura em que o bit vai de 0 → 1; `n` (`┤N├`) na de 1 → 0. Cada contato tem sua própria memória de borda.
- Em ST: `VAR B : R_TRIG; END_VAR` … `B(CLK := I0); IF B.Q THEN ...`. O nome não pode ser um endereço.

### Matemática, LIMIT e SCALE

- A condição da rede é o **EN**: falsa → o destino não é escrito.
- `div` por constante 0 é erro de compilação; por um operando que vale 0, não escreve.
- `scale`: `out = (in − inMin)·(outMax − outMin)/(inMax − inMin) + outMin`. `clamp` (padrão `true`) limita à faixa de saída — ex.: 4–20 mA → 0–100 % com 3,9 mA dá 0 %. Em ST, `SCALE(...)` **não** limita: combine com `LIMIT`.

### PID

Estilo PID_Compact simplificado, posicional, calculado a cada `sampleMs` de **tempo virtual** (soma dos `dt` das varreduras; 0 = toda varredura) — determinístico.

- `e = SP − PV` (ação reversa, padrão: a saída sobe quando PV < SP, ex.: aquecimento, enchimento). `invert: true` = ação direta (`e = PV − SP`, ex.: resfriamento, esvaziamento).
- `P = Kp·e`; `I += Kp·e·T/Ti` (Ti em s; 0 desliga); `D = −Kp·Td·ΔPV/T` (Td em s; derivada na medição, sem "chute" ao mudar o SP).
- Saída = P + I + D limitada a `outMin..outMax`. **Anti-windup**: com a saída saturada, a integral fica limitada ao que cabe na faixa — a saída sai da saturação assim que o erro inverte.
- **Manual** (`manual` = bit em 1): saída = `manualValue` (limitado); a integral acompanha para voltar ao automático sem degrau.
- **EN** (condição da rede) falso: malha congelada (não calcula nem escreve). PV inválido (`AIx` ausente): mantém a saída e sinaliza `PV inválido` no monitor.
- Kp, Ti, Td, SP e PV aceitam operandos (ex.: SP em `MD0` ou `MW0` escrito pelo SCADA; Kp com casas decimais em `MD2`).
- Estado por instância `PIDx` (manifesto `pidLoops`). O monitor e o Modbus mostram SP, PV e saída.

### Malha fechada com processo simulado

Os componentes da categoria **Processos** (tanque, forno — ver [COMPONENT-SDK.md](COMPONENT-SDK.md#processos-simulados)) fecham a malha na bancada: o transmissor do processo vai na AI, o programa calcula e a AQ comanda a válvula/potência. Exemplos: `processo-tanque-pid-nivel` (Ladder: AI → SCALE em MD → PID com Kp/Ti em MD → AQ 4–20 mA na válvula) e `processo-forno-pid` (ST: PID 0–10 V ou liga/desliga com histerese no SSR, termostato NF de segurança em série).

## Ladder (formato JSON no projeto)

```json
"program": {
  "language": "ladder",
  "rungs": [
    {
      "comment": "Partida com selo",
      "branches": [
        [ { "kind": "no", "address": "I0" }, { "kind": "no", "address": "I1" } ],
        [ { "kind": "no", "address": "I0" }, { "kind": "no", "address": "Q0" } ]
      ],
      "output": { "kind": "coil", "address": "Q0" }
    },
    {
      "branches": [[ { "kind": "compare", "address": "AI0", "op": ">=", "value": 7 } ]],
      "output": { "kind": "ton", "address": "T0", "presetMs": 2000 }
    }
  ]
}
```

- Rede = OU entre `branches`; cada ramo = E entre contatos em série.
- Contatos: `no`, `nc`, `p` (borda de subida), `n` (borda de descida), `compare` (`>`, `>=`, `<`, `<=`, `==`, `<>`).
- `compare` aceita um operando numérico (AIx, MWx, AQx, Tx.ET, Cx.CV, PIDx.OUT), contra um número (`value`) ou outro valor (`against`).
- Erros são reportados por rede (`rede 2: endereço "I9" não existe...`).
- Operandos (`LadderOperand`): número ou string com endereço (`"MW3"`, `"T0.ET"`).

Formato de cada saída:

```jsonc
{ "kind": "coil" | "set" | "reset", "address": "Q0" }
{ "kind": "ton" | "tof" | "tp", "address": "T0", "presetMs": 2000 }            // ou "presetMs": "MW3"
{ "kind": "ctu", "address": "C0", "preset": 10, "reset": "I1" }
{ "kind": "ctd", "address": "C1", "preset": 5, "load": "I2" }
{ "kind": "ctud", "address": "C2", "preset": "MW4", "down": "I1", "reset": "I2", "load": "I3" }
{ "kind": "move", "address": "MW0", "source": "AI0" }                          // ou "value": 500
{ "kind": "add" | "sub" | "mul" | "div", "address": "MW1", "in1": "MW0", "in2": 10 }
{ "kind": "limit", "address": "AQ0", "in": "MW2", "min": 4, "max": 20 }
{ "kind": "scale", "address": "MW1", "in": "AI1", "inMin": 4, "inMax": 20, "outMin": 0, "outMax": 1000 }  // "clamp": false para não limitar
{ "kind": "pid", "address": "PID0", "output": "AQ0", "sp": "MW0", "pv": "MW1",
  "kp": 0.04, "ti": 15, "td": 0, "sampleMs": 100, "outMin": 4, "outMax": 20,
  "manual": "I1", "manualValue": 12, "invert": false }
```

Exemplo completo: [`examples/clp-ladder-pid-nivel.project.json`](../examples/clp-ladder-pid-nivel.project.json) — nível 4–20 mA → SCALE → PID → válvula 4–20 mA (módulo AQ2), alarme de nível alto com TON e contador de alarmes por borda.

### Editor Ladder (interface)

- Cada rede é desenhada: trilho de alimentação, contatos em série/paralelo, bloco de saída. **Tocar** em um contato ou bloco abre o painel de propriedades logo abaixo — nada depende de hover.
- **Paleta** no fim da lista: tocar em um bloco cria uma rede com ele (o endereço sugerido é o primeiro ainda livre). Em uma saída, *Trocar bloco* mostra a mesma paleta.
- Operandos aceitam número ou endereço (com sugestões). Erros de compilação aparecem na própria rede.
- Com a simulação rodando, contatos e bobinas que conduzem ficam verdes e os blocos mostram ET, CV, valor do destino e o estado do PID (AUTO/MANUAL, saída). O painel lateral mostra contadores (CV/PV) e malhas PID (SP, PV, saída, termos P/I/D).
- *Converter Ladder → ST* gera ST equivalente (mesma IR), incluindo `R_TRIG`/`F_TRIG` para contatos de borda.

### Tamanho do editor e janela própria

- **A− / A+** ajustam o tamanho do texto do ST e do desenho do Ladder (85 % a 175 %).
- **⤢ Maximizar** faz o editor ocupar a tela inteira; **⤡ Restaurar** volta ao tamanho normal. O zoom e o modo maximizado ficam salvos neste navegador.
- **⧉ Nova janela** abre o editor numa janela própria (endereço `…#plc=PLC1`), levando o que já foi digitado. A simulação continua na janela principal:
  - a janela recebe o projeto e a memória do CLP ao vivo;
  - **Aplicar** grava o programa no projeto e, se estiver simulando, carrega no CLP online;
  - se a janela principal estiver fechada, o editor avisa que ela não respondeu.
- No celular, o editor já ocupa a tela inteira; ali ficam só os botões de tamanho do texto.


## Structured Text (subconjunto IEC 61131-3)

```iecst
VAR  T1 : TOF;  C1 : CTUD;  Borda : R_TRIG;  PID0 : PID;  END_VAR
                                     (* tipos: TON (padrão p/ T), TOF, TP; CTU (padrão p/ C), CTD, CTUD;
                                        R_TRIG/F_TRIG (nome livre); PID (PIDx) *)

Q0 := (I1 OR Q0) AND I0;             // atribuição de bit (Q ou M)

IF AI0 >= 7.0 THEN
  M1 := TRUE;
ELSIF NOT VALID(AI1) THEN
  M1 := FALSE;
ELSE
  M1 := M2 XOR M3;
END_IF;

T0(IN := M1, PT := T#2s500ms);       // chamada de temporizador
Q1 := T0.Q;
M4 := T0.ET > 1000;                  // tempo decorrido em ms
M5 := (AI1 - 4.0) * 100.0 / 16.0 > 80.0;
MW0 := (AI1 - 4.0) * 1000 / 16;      // word INT16: arredonda e satura em -32768..32767
Q2 := AI0 * 100 > MW1;               // MW1 = setpoint escrito pelo SCADA via Modbus

T2(IN := I2, PT := MW3);             // PT por expressão (ms)
C0(CU := I3, R := I0, PV := 10);     // contador: C0.Q, C0.CV
C1(CU := I2, CD := I3, R := M6, LD := M7, PV := 5);   // C1.QU, C1.QD, C1.CV
Borda(CLK := I1);
IF Borda.Q THEN MW4 := MW4 + 1; END_IF;
MW5 := LIMIT(0, SCALE(AI1, 4, 20, 0, 1000), 1000);

PID0(SP := MW0 / 10.0, PV := AI1, KP := 2.0, TI := T#8s, TD := 0,
     CYCLE := T#100ms, OUT_MIN := 4, OUT_MAX := 20,
     MAN := I3, MAN_VAL := 12, INVERT := FALSE, OUT => AQ0);
M6 := PID0.OUT > 19.0;
```

- Operadores: `NOT`, `AND`/`&`, `XOR`, `OR`, `=`, `<>`, `<`, `<=`, `>`, `>=`, `+`, `-`, `*`, `/`, parênteses.
- Literais: `TRUE`, `FALSE`, números, tempos `T#1h2m3s450ms` / `TIME#200ms`.
- Funções: `VALID(AIx)`, `MIN`, `MAX`, `LIMIT(mn, x, mx)`, `ABS`, `SCALE(x, inMin, inMax, outMin, outMax)` (faixas constantes).
- Membros: temporizador `.Q`, `.ET`; contador `.Q`, `.QU`, `.QD`, `.CV`; R_TRIG/F_TRIG `.Q`; PID `.OUT`.
- Chamadas de bloco: parâmetros por nome (`A := expr`); saída do PID com `OUT => AQx|MWx`. PID: `EN` (padrão TRUE), `SP`, `PV`, `KP` obrigatórios; `TI`/`TD` em segundos (literal `T#..` é convertido); `CYCLE` em ms; `OUT_MIN`/`OUT_MAX` constantes; `INVERT` TRUE/FALSE.
- Comentários `(* ... *)` e `// ...`. Palavras-chave sem distinção de maiúsculas.
- Checagem de tipos (bit × número) e endereços na compilação, com número da linha.
- Words: atribuir expressão inválida (sinal analógico ausente, divisão por zero) mantém o valor anterior.
- Ainda não suportado: variáveis declaradas pelo usuário (além das instâncias de bloco), REAL em memória (MD), funções do usuário, laços.

## API

```ts
sim.advance(ms)                       // avança o tempo virtual
sim.setProgram('PLC1', program)       // compila e troca; inválido → PlcCompileError, programa antigo segue
sim.plcMemory('PLC1')                 // imagem de memória para monitoração online
sim.setState('PLC1', 'run', false)    // STOP

import { compileSt, compileLadder, ladderToSt, PlcRuntime } from '@quadrolab/plc'   // uso isolado (testes, editor)
```

## Próximos passos

- Ladder: blocos com mais de uma entrada booleana desenhados como caixas com pinos (hoje R/LD/CD são bits por endereço), ENO.
- Contadores e PID retentivos configuráveis; autoajuste do PID.
