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
| I0..I3 | Lê 1 quando o borne está no + de uma fonte CC cujo 0 V está no M do CLP (referência comum). |
| Q0..Q3 | Saída tipo fonte (PNP): Q = 1 liga o borne ao L+. |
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
sim.plcMemory('PLC1');        // { bits, analog, timers, scans }
```

Cada ciclo: lê entradas da rede atual → executa a IR em ordem (rede a rede, escrita imediata na imagem) → aplica saídas → resolve o circuito se alguma saída mudou. Determinístico: mesma sequência de ações e tempos produz os mesmos eventos.

O CLI headless (`packages/modbus/src/cli.ts`) avança o tempo junto do relógio real.

## Endereços

| Área | Endereços | Leitura | Escrita |
|---|---|---|---|
| Entradas | I0..I3 | ✓ | — |
| Saídas | Q0..Q3 | ✓ | ✓ |
| Memórias | M0..M7 | ✓ | ✓ |
| Temporizadores | T0..T3 (bit = saída Q) | ✓ | via chamada TON/TOF |
| Words INT16 | MW0..MW15 | ✓ (número) | ✓ (`MW0 := expr;`, MOVE) e via Modbus |
| Analógicas | AI0 (V), AI1 (mA) | ✓ (número) | — |
| Saídas analógicas | AQ0.. (com módulo AQ2) | ✓ (número) | ✓ (`AQ0 := expr;`, MOVE) |

Quantidades vêm do manifesto (`memoryBits`, `timers`, listas de I/O) — outro CLP com 16 entradas é só outro manifesto.

## Módulos de expansão

O CLP genérico aceita até **8 módulos** no barramento (`expansion.maxModules` no manifesto da CPU). Cada módulo é um componente do quadro (`plc-exp-di8`, `plc-exp-di16`, `plc-exp-do8`, `plc-exp-ai4-v`, `plc-exp-ai4-ma`, `plc-exp-aq2-v`, `plc-exp-aq2-ma`) acoplado a uma CPU pela instância:

```json
{ "id": "SM1", "type": "plc-exp-di8", "expansionOf": "PLC1", "slot": 1 }
```

- **Endereçamento contínuo:** cada área (I, Q, AI, AQ) continua de onde a CPU parou, na ordem dos slots. CPU com I0–I3 + DI8 no slot 1 → I4–I11; DO8 no slot 2 → Q4–Q11; AI4 → a partir de AI2. Sem `slot`, vale a ordem no projeto (depois dos numerados). Trocar o slot renumera; o compilador acusa endereços que deixaram de existir.
- **Barramento:** o módulo é alimentado e comandado pela CPU. O estado `powered` (LED) acompanha a CPU. Entradas digitais leem 1 com o + da fonte cujo 0 V é o M da CPU, como na CPU. Saídas digitais conectam o borne L+ do próprio módulo (alimentação das saídas). Entradas analógicas usam o M da CPU como referência; saídas analógicas usam o M do próprio módulo.
- **Saídas analógicas:** o programa escreve em unidade de engenharia (V ou mA). O sinal é limitado à faixa do módulo; com a CPU fora de RUN a saída vai a 0 (em 4–20 mA isso é falha de sinal para quem lê).
- **Na interface:** um módulo adicionado da biblioteca acopla sozinho na primeira CPU com vaga. O Inspector mostra *Acoplado a*, *Slot* e o endereço global de cada borne; os bornes do módulo na placa exibem o endereço global.
- **Indicador analógico** (`analog-meter-v`, `analog-meter-ma`): mostra o valor de uma AQ (ou de um simulador) ligada em SIG/COM; "—" sem sinal válido.

## Temporizadores

- **TON**: com IN = 1 conta a partir do ciclo seguinte à borda de subida; Q = 1 quando o decorrido ≥ PT. IN = 0 zera.
- **TOF**: Q = 1 enquanto IN = 1; ao cair IN, Q continua 1 por PT e depois vai a 0.
- Cada temporizador só pode ser chamado em **um** lugar do programa (erro de compilação caso contrário).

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
- Contatos: `no`, `nc`, `compare` (`>`, `>=`, `<`, `<=`, `==`, `<>` contra um número, só em AI).
- Saídas: `coil`, `set`, `reset`, `ton`, `tof` (`presetMs`), `move` (copia `source` AIx/MWx ou a constante `value` para a word `address`).
- `compare` aceita AIx ou MWx, contra um número (`value`) ou outro valor (`against`).
- Erros são reportados por rede (`rede 2: endereço "I9" não existe...`).

## Structured Text (subconjunto IEC 61131-3)

```iecst
VAR  T1 : TOF;  END_VAR              (* opcional: tipo dos temporizadores, padrão TON *)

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
```

- Operadores: `NOT`, `AND`/`&`, `XOR`, `OR`, `=`, `<>`, `<`, `<=`, `>`, `>=`, `+`, `-`, `*`, `/`, parênteses.
- Literais: `TRUE`, `FALSE`, números, tempos `T#1h2m3s450ms` / `TIME#200ms`.
- Funções: `VALID(AIx)`. Membros de temporizador: `.Q`, `.ET`.
- Comentários `(* ... *)` e `// ...`. Palavras-chave sem distinção de maiúsculas.
- Checagem de tipos (bit × número) e endereços na compilação, com número da linha.
- Words: atribuir expressão inválida (sinal analógico ausente, divisão por zero) mantém o valor anterior.
- Ainda não suportado: variáveis declaradas pelo usuário (além de timers), REAL em memória (MD), contadores, funções do usuário, laços.

## API

```ts
sim.advance(ms)                       // avança o tempo virtual
sim.setProgram('PLC1', program)       // compila e troca; inválido → PlcCompileError, programa antigo segue
sim.plcMemory('PLC1')                 // imagem de memória para monitoração online
sim.setState('PLC1', 'run', false)    // STOP

import { compileSt, compileLadder, PlcRuntime } from '@quadrolab/plc'   // uso isolado (testes, editor)
```

## Próximos passos

- Monitoração online no editor (estado de cada contato/rede) — a IR já permite.
- Contadores e bordas: CTU/CTD, R_TRIG/F_TRIG.
