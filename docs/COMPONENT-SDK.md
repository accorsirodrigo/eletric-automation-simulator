# SDK de componentes (manifesto v1)

> **Com um agente (Claude Code):** a skill [`novo-componente`](../.claude/skills/novo-componente/SKILL.md) entrevista você (descrição, aplicação, tensão, bornes, acionamento), cria o `manifest.json` + `docs.md` só com behaviors existentes e testa com um mini-quadro. Ela recusa o que exige código novo (CLP, relé programável, Arduino); temporizadores entram pelo behavior `timer`.

Um componente é uma pasta:

```
components/relay-24vdc-1no1nc/
├── manifest.json   # obrigatório
└── docs.md         # ficha ⓘ (opcional; anexada como `documentation`)
```

Schema: `schemas/component-manifest.v1.json` (gerado por `npm run validate:components` a partir de `packages/core/src/schema.ts`). Coloque `"$schema": "../../schemas/component-manifest.v1.json"` para autocompletar no VS Code.

## Campos

| Campo | Descrição |
|---|---|
| `schemaVersion` | sempre `1` |
| `id` | kebab-case, estável |
| `version` | SemVer do manifesto (mudou conteúdo → incrementa) |
| `category`, `name`, `prefix` | biblioteca da UI e tag automática (`K1`, `S2`) |
| `terminals[]` | `id`, `label?`, `role?`, `description?` (ficha ⓘ), `position?` (0..1 no desenho) |
| `states[]` | `id`, `type` (`boolean`/`number`), `default`, `control?` |
| `behaviors[]` | composição de primitivas (abaixo) |
| `appearance` | dicas visuais (mm, cor, estado que acende indicador). Sem lógica. |
| `schematic` | dica do símbolo no esquema elétrico exportado: `load` (`coil` padrão, `lamp`, `generic`) e `actuator` dos contatos (`push`, `estop`, `switch`, `selector`, `breaker`, `thermal`). Sem lógica; ausente = símbolo padrão derivado dos behaviors. |

`control` torna o estado manipulável pela UI **e** por um mestre Modbus: `momentary` (botão, boolean), `toggle` (chave mantida, boolean), `selector` (posições discretas, number + `options`), `slider` (number, `min`/`max`/`step`/`unit`). Estados sem `control` são calculados pela engine. `text` opcional muda o texto do botão na face (ex.: `"RESET"`).

Um projeto pode definir o valor inicial de estados controláveis por instância: `"states": { "on": false }`.

## Behaviors disponíveis

| type | Campos | Efeito |
|---|---|---|
| `power-source` | `positive`, `negative`, `voltage`, `kind`, `maxCurrentMa?` | potenciais CC (+ / −); `maxCurrentMa` = capacidade declarada (ver [orçamento de corrente](#regras-elétricas-f70)) |
| `three-phase-source` | `phases[3]`, `voltage`, `frequency?` | três potenciais de fase, sequência L1→L2→L3 |
| `load` | `terminals[2]`, `state`, `ratedVoltage?`, `polarized?`, `currentMa?` ou `currentState?` (number em A) | `state=true` quando liga + e − da mesma fonte CC; `polarized` exige + no 1º borne; `currentMa` = consumo declarado |
| `current-sensor` | `paths[[a,b],...]`, `state` (number calculado, A) | sensor em série: soma o consumo das cargas cujo circuito passa pelo `contact`/`bridge` do caminho; com vários polos, vale o maior (ADR 0012) |
| `flow-source` | `terminal`, `activeState` | saída de fluido: há vazão enquanto o estado boolean é verdadeiro |
| `flow-sink` | `terminal`, `state` | entrada de fluido: `state` = há um `flow-source` ativo ligado por fio ao borne |
| `three-phase-load` | `terminals[3]`, `state`, `reverseState?` | `state=true` com 3 fases distintas da mesma fonte; `reverseState=true` se a sequência estiver invertida |
| `contact` | `terminals[2]`, `normallyClosed`, `controlledBy`, `activeWhen?` | conduz conforme estado (boolean, ou number == `activeWhen`) |
| `bridge` | `terminals[]` | ligação interna fixa |
| `analog-source` | `signal` (`voltage`/`current`), `terminals` [SIG, COM], `state` | sinal analógico lido por entradas AI (não é potencial elétrico) |
| `plc-runtime` | `supply`, `poweredState`, `runState`, `digitalInputs[]`, `digitalOutputs[]`, `analogInputs[]`, `analogOutputs[]?`, `expansion?`, `inputVoltage?`, `outputMaxCurrentMa?`, `memoryBits`, `memoryWords?`, `timers`, `counters?`, `pidLoops?`, `scanTimeMs`, `languages`, `modbus?` | controlador programável (ver [PLC.md](PLC.md)); o programa fica na instância do projeto |
| `plc-expansion` | `poweredState`, `outputSupply?`, `analogCommon?`, `inputVoltage?`, `outputMaxCurrentMa?`, `digitalInputs[]?`, `digitalOutputs[]?`, `analogInputs[]?`, `analogOutputs[]?` | módulo de expansão; endereços locais no manifesto, globais na CPU onde a instância está acoplada (`expansionOf`, `slot`) |
| `mcu` | `chip` (`atmega328p`), `clockHz`, `supply` {positive, negative, voltage}, `poweredState`, `resetState?` (momentary), `pins[]` (`terminal`, `port` B/C/D, `bit`, `adc?`, `levelState?`), `pinMaxCurrentMa?` | microcontrolador emulado (F7.1): roda o firmware Intel HEX da instância (`firmware`) — ver [Microcontrolador](#microcontrolador-mcu-f71) |
| `analog-meter` | `signal`, `terminals` [SIG, COM], `state` (number calculado), `min`, `max`, `unit` | lê o sinal de uma saída analógica ou simulador; NaN sem sinal válido |
| `timer` | `mode` (`on-delay`/`off-delay`/`pulse`/`cycle`), `inputs[]`, `output`, `presetMs` **ou** `presetState` + `presetUnit?` (`ms`/`s`/`min`, padrão `s`), `elapsed?`, `latch?` | temporizador em tempo virtual: escreve `output` a partir do E dos estados de `inputs` (ver abaixo) |
| `process` | `model` (`integrator`/`first-order`), `state` (number calculado), `min`, `max`, `unit`, `inputs[]` (`state?`, `min?`, `max?`, `gain`, `label?`), `timeConstantS?`, `base?`, `label?`, `adjustable?` (a variável tem slider) | processo simulado integrado no tempo virtual (ver abaixo) |
| `analog-transmitter` | `signal`, `terminals` [SIG, COM], `state` (number), `rangeMin`, `rangeMax`, `outMin`, `outMax` | converte um estado number em sinal 0–10 V / 4–20 mA lido por AI ou indicador |
| `threshold` | `input` (number), `state` (boolean calculado), `mode` (`above`/`below`/`over` = estritamente acima), `at` (número ou id de estado number), `hysteresis?` | chave de limiar com histerese; combine com `contact` |

### Temporizador (`timer`)

O tempo é o **tempo virtual** da engine (`sim.advance(ms)`), o mesmo do CLP: nada de relógio real, então a mesma sequência de entradas gera os mesmos eventos, e vários `advance` pequenos dão o mesmo resultado que um grande.

| `mode` | Condição sobe | Condição cai |
|---|---|---|
| `on-delay` (TON) | conta; `output` liga ao completar o preset | `output` desliga e a contagem zera na hora |
| `off-delay` (TOF) | `output` liga na hora; contagem zerada | conta; `output` desliga ao completar o preset |
| `pulse` (TP) | na borda de subida, `output` liga pelo preset (não redisparável) | não corta o pulso; zera depois que ele termina |
| `cycle` (pisca-pisca) | `output` alterna: ligado pelo preset, desligado pelo preset, começando ligado | `output` desliga e o ciclo zera na hora |

- **Condição:** E (AND) dos estados boolean de `inputs` (normalmente o `energized` da bobina, mas pode ser um `toggle`).
- **Tempo:** `presetMs` fixo, ou `presetState` (estado number com `slider`/`selector`) para ajuste por instância; mudar o ajuste durante a contagem vale na hora. Preset 0 ou negativo = imediato.
- **`elapsed`:** estado number calculado com o tempo decorrido em ms (limitado ao preset). A UI desenha a contagem na face do componente e o Modbus pode lê-lo por binding.
- **`latch`** (só `on-delay`): ao completar, liga `output` e não desliga mais; o estado precisa ter `control` `toggle`, que serve de TRIP manual e de rearme. Rearmar com a condição ainda presente reinicia a contagem. É o modelo do relé térmico.
- **`setState` sem `advance`:** o tempo não anda. Mudanças imediatas (TON caindo, TOF ligando, TP disparando) aparecem na hora; vencimentos só em `advance`.
- **Solver:** o temporizador é avaliado como uma carga, a cada iteração; a saída só muda por causa da condição ou por vencimento, então ele não cria oscilação sozinho. Em `advance`, cada vencimento é um evento no instante exato, tratado antes da varredura de CLP do mesmo instante.

Curto-circuito: potenciais de **classes diferentes** na mesma rede (+24 V com 0 V, L1 com L2, 24 Vcc com fase). Fontes iguais em paralelo (dois 0 V ligados) não são curto.

| Componente | Composição |
|---|---|
| Botão NA/NF | estado `momentary` + `contact` |
| Emergência | estado `toggle` `latched` + `contact` NF |
| Seletora I-0-II | estado `selector` `position` + 2 `contact` com `activeWhen` 1 e 2 |
| Disjuntor nP | estado `toggle` `on` (default true) + n `contact` NA |
| Relé térmico | estado `toggle` `tripped` + polos NF + 95-96 NF + 97-98 NA; disparo por tempo: `toggle` `overload` + `timer` `on-delay` com `latch` escrevendo `tripped` |
| Relé temporizador TON / TOF | `load` A1-A2 (`energized`) + `timer` (`on-delay`/`off-delay`, ajuste `delay` em slider) + contatos 15-18 NA e 15-16 NF controlados por `output` |
| Relé / contator | `load` A1-A2 + contatos NA/NF controlados por `energized` |
| Motor 3~ | `three-phase-load` com `running` e `reverse` |
| Borne / distribuidor | `bridge` |
| CLP | `plc-runtime` + estados `powered` (calculado) e `run` (toggle) |
| Simulador 0–10 V / 4–20 mA | `analog-source` + estado `value` (slider) |
| Módulo de expansão DI/DO/AI/AQ | `plc-expansion` + estado `powered` (calculado) |
| Indicador analógico | `analog-meter` + estado `value` (number calculado) |
| Módulo relé 5 V / relé de interface | `load` (IN–GND 5 V, ou A1–A2 24 V) + contatos COM/NA/NF |
| Optoacoplador | `load` na entrada (A–K, `ratedVoltage` da entrada, `polarized: true`) + `contact` C–E na saída |
| Tanque simulado | `process` integrador (`level`) + `load` da bomba/válvula ou `analog-meter` da válvula proporcional como entradas + `threshold` + `contact` (LSL/LSH) + `analog-transmitter` (LT) |
| Forno simulado | `process` de 1ª ordem (`temperature`, τ, `base` = ambiente) + `load` (SSR) e `analog-meter` 0–10 V como entradas + `threshold` com `at` em slider + `contact` NA/NF (termostato) + `analog-transmitter` (TT) |
| Relé de sobrecarga por corrente | `current-sensor` nos polos + `threshold` `over` (ajuste em slider) + `timer` `on-delay` com `latch` |
| Bomba e caixa d'água | bomba: `load` (`currentState`) + `flow-source`; caixa: `flow-sink` + `process` `adjustable` + `threshold` + `contact` |
| Driver ULN2003 | por canal: `load` (INn–GND 5 V) + `contact` (OUTn–GND), saída em coletor aberto |

## Regras elétricas (F7.0)

A simulação continua **lógica**: não há resistência, queda de tensão nem cálculo de corrente. As regras abaixo são declarativas e opcionais — campo ausente = comportamento anterior, então manifestos de terceiros continuam valendo. Todas geram falhas na lista de falhas da bancada (componentes envolvidos em destaque).

| Campo | Onde | Regra | Falha |
|---|---|---|---|
| `ratedVoltage` | `load` | só energiza com fonte dessa tensão | `voltage-mismatch` (carga desligada) |
| `polarized: true` | `load` | só energiza com o + da fonte no **1º** borne (`terminals[0]`, ex.: A/anodo) e o − no 2º. Invertida não energiza. | `reverse-polarity` (carga desligada) |
| `inputVoltage` | `plc-runtime`, `plc-expansion` | tensão nominal das entradas digitais. O + de uma fonte de tensão **maior**, referenciada ao M do CLP, é sobretensão: a entrada **lê 0**. Tensão menor ou igual lê 1, como antes. | `input-overvoltage` |
| `currentMa` | `load` | consumo declarado enquanto a carga está energizada | — |
| `maxCurrentMa` | `power-source` | capacidade da fonte: soma de `currentMa` das cargas que ela energiza | `overload` |
| `outputMaxCurrentMa` | `plc-runtime`, `plc-expansion` | limite de **cada** saída digital ligada | `overload` |

Prioridade numa mesma carga: tensão errada > polaridade (uma falha só por ligação).

**Orçamento de corrente — atribuição.** Uma carga "conta" quando está energizada e declara `currentMa`:
- para a **fonte** cujo + e − fecham o circuito dela (se duas fontes a energizam, conta nas duas);
- para uma **saída digital ligada** de CLP/módulo quando o borne da carga que recebe o + está na mesma rede do borne da saída, com as redes montadas **sem** as ligações internas saída↔L+ dos CLPs. Assim, carga atrás de contatos/botões alimentados pela saída conta para ela; carga ligada direto no L+ não conta. Duas saídas ligadas no mesmo fio somam as mesmas cargas (o modelo não divide corrente).

Passou do limite (soma **maior** que o limite) → falha `overload` com a soma, a lista de cargas e o limite. É **só aviso**: nada é desligado (sem disparo térmico, sem queda de tensão), o que mantém a simulação determinística e sem oscilação. Fora do modelo: corrente das entradas do CLP, consumo próprio do CLP/módulos, limite de corrente em contatos (`contact`) e no ULN2003, e partida (inrush). Decisão em [ADR 0007](adr/0007-orcamento-de-corrente-declarativo.md).

Valores de referência nos manifestos do repositório (aproximados, didáticos): fonte 5 V 500 mA (USB), fonte 24 V 5 A, saída de CLP/DO 500 mA, módulo relé 5 V 70 mA, sinaleiro 24 V 20 mA, relé 24 V 17–36 mA, contator 24 Vcc 100–125 mA, LED de optoacoplador 10 mA, entrada do ULN2003 1 mA.

## Processos simulados

O behavior `process` guarda uma variável física (nível, temperatura, pressão) num estado number **calculado** e a integra no tempo virtual, em subpassos fixos de 50 ms numa grade absoluta (resultado idêntico com `advance` em pedaços ou de uma vez — ver [ADR 0010](adr/0010-processos-simulados.md)).

- `integrator`: `x' = Σ gain·f` (unidade/s). Ex.: tanque — bomba `+4`, válvula de saída `−3`.
- `first-order`: `τ·x' = (base + Σ gain·f) − x`, solução exata por subpasso (estável, sem oscilação). Ex.: forno — `base` 25 °C, resistência `+300`, `timeConstantS` 60.
- Cada entrada lê um estado **do próprio componente** e vira uma fração `f` de 0 a 1: boolean (ligado = 1), number escalado de `min..max` (padrão: `min/max` do `control`; obrigatório para estados sem control, como o de um `analog-meter`; NaN = 0), ou constante 1 sem `state`.
- O valor fica limitado a `min..max`; o default do estado é a condição inicial, e o projeto pode mudá-la por instância (`"states": { "level": 30 }`).
- Saídas: `analog-transmitter` (sinal para AI), `threshold` + `contact` (chaves digitais) e estados boolean como `overflow`/`empty` (ex.: `threshold` `above` em `max`).
- A UI desenha uma face genérica: valor, barra com marcas dos limiares e chips dos estados boolean calculados; sliders do componente (consumo, ajuste do termostato) aparecem como controles.

```json
{ "type": "process", "model": "integrator", "state": "level", "min": 0, "max": 100, "unit": "%",
  "inputs": [ { "state": "valve", "min": 4, "max": 20, "gain": 5 }, { "state": "consumption", "gain": -3 } ] }
```

## Microcontrolador (`mcu`, F7.1)

O behavior `mcu` liga um chip emulado (hoje só o ATmega328P, via avr8js) aos bornes da placa. O
programa **não** está no manifesto: cada instância traz o firmware compilado em
`ComponentInstance.firmware = { "format": "ihex", "name": "blink.ino.hex", "hex": ":100000..." }`.
O HEX é validado (checksum, tamanho ≤ 32 KB) e roda isolado — [ADR 0011](adr/0011-firmware-como-dado-em-emulador.md).

- `pins[]` mapeia borne → porta/bit do chip; `adc` marca os pinos com canal analógico; `levelState`
  (boolean calculado) acompanha o nível do pino (ex.: LED "L" no D13).
- Saída HIGH une o borne a `supply.positive`; LOW a `supply.negative`. Entrada lê o potencial da rede
  (fonte de até `supply.voltage`); acima disso → `input-overvoltage`. Pull-up interno sem potencial lê 1.
- `pinMaxCurrentMa` entra no orçamento de corrente (falha `overload`, só aviso).
- `resetState` (momentary) segura o chip em reset; perder a alimentação também reinicia.
- Um componente tem no máximo um controlador (`mcu` ou `plc-runtime`).

```json
{ "type": "mcu", "chip": "atmega328p", "clockHz": 16000000,
  "supply": { "positive": "5V", "negative": "GND", "voltage": 5 },
  "poweredState": "powered", "resetState": "reset", "pinMaxCurrentMa": 20,
  "pins": [ { "terminal": "D13", "port": "B", "bit": 5, "levelState": "ledL" },
            { "terminal": "A0", "port": "C", "bit": 0, "adc": 0 } ] }
```

## Regras validadas

- terminais/estados referenciados existem; `momentary`/`toggle` são boolean, `selector`/`slider` são number;
- `contact` em estado number exige `activeWhen` válido (uma das `options`);
- estado escrito por `load`/`three-phase-load`/`timer`/`threshold`/`process`/`analog-meter` não pode ter `control` (exceto `timer` com `latch`, que exige `toggle`) e só um behavior escreve cada estado;
- `inputVoltage` exige entradas digitais e `outputMaxCurrentMa` exige saídas digitais no mesmo behavior; `currentMa`, `maxCurrentMa` e `inputVoltage` são > 0;
- `timer`: `inputs` boolean existentes e diferentes de `output`; exatamente um entre `presetMs` e `presetState` (number); `elapsed` number calculado; `latch` só com `on-delay`;
- `process`: faixa válida, `first-order` exige `timeConstantS`, entradas number precisam de faixa; `analog-transmitter` e `threshold` leem estados number;
- `mcu`: bornes existem e são distintos; um borne por pino do chip; canal de ADC sem repetição; `resetState` boolean momentary; alimentação não pode ser pino.
- mesma `version` com conteúdo diferente é recusada pelo registry.

## Carregar em runtime

```ts
registry.register(jsonImportadoPeloUsuario); // valida e disponibiliza; nenhuma recompilação
```

Teste de referência: `packages/engine/test/simulation.test.ts` → "variante de relé carregada em runtime".
