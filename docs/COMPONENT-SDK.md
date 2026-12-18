# SDK de componentes (manifesto v1)

> **Com um agente (Claude Code):** a skill [`novo-componente`](../.claude/skills/novo-componente/SKILL.md) entrevista você (descrição, aplicação, tensão, bornes, acionamento), cria o `manifest.json` + `docs.md` só com behaviors existentes e testa com um mini-quadro. Ela recusa o que exige código novo (CLP, relé programável, Arduino, temporizadores).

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

`control` torna o estado manipulável pela UI **e** por um mestre Modbus: `momentary` (botão, boolean), `toggle` (chave mantida, boolean), `selector` (posições discretas, number + `options`), `slider` (number, `min`/`max`/`step`/`unit`). Estados sem `control` são calculados pela engine.

Um projeto pode definir o valor inicial de estados controláveis por instância: `"states": { "on": false }`.

## Behaviors disponíveis

| type | Campos | Efeito |
|---|---|---|
| `power-source` | `positive`, `negative`, `voltage`, `kind`, `maxCurrentMa?` | potenciais CC (+ / −); `maxCurrentMa` = capacidade declarada (ver [orçamento de corrente](#regras-elétricas-f70)) |
| `three-phase-source` | `phases[3]`, `voltage`, `frequency?` | três potenciais de fase, sequência L1→L2→L3 |
| `load` | `terminals[2]`, `state`, `ratedVoltage?`, `polarized?`, `currentMa?` | `state=true` quando liga + e − da mesma fonte CC; `polarized` exige + no 1º borne; `currentMa` = consumo declarado |
| `three-phase-load` | `terminals[3]`, `state`, `reverseState?` | `state=true` com 3 fases distintas da mesma fonte; `reverseState=true` se a sequência estiver invertida |
| `contact` | `terminals[2]`, `normallyClosed`, `controlledBy`, `activeWhen?` | conduz conforme estado (boolean, ou number == `activeWhen`) |
| `bridge` | `terminals[]` | ligação interna fixa |
| `analog-source` | `signal` (`voltage`/`current`), `terminals` [SIG, COM], `state` | sinal analógico lido por entradas AI (não é potencial elétrico) |
| `plc-runtime` | `supply`, `poweredState`, `runState`, `digitalInputs[]`, `digitalOutputs[]`, `analogInputs[]`, `analogOutputs[]?`, `expansion?`, `inputVoltage?`, `outputMaxCurrentMa?`, `memoryBits`, `memoryWords?`, `timers`, `counters?`, `pidLoops?`, `scanTimeMs`, `languages`, `modbus?` | controlador programável (ver [PLC.md](PLC.md)); o programa fica na instância do projeto |
| `plc-expansion` | `poweredState`, `outputSupply?`, `analogCommon?`, `inputVoltage?`, `outputMaxCurrentMa?`, `digitalInputs[]?`, `digitalOutputs[]?`, `analogInputs[]?`, `analogOutputs[]?` | módulo de expansão; endereços locais no manifesto, globais na CPU onde a instância está acoplada (`expansionOf`, `slot`) |
| `analog-meter` | `signal`, `terminals` [SIG, COM], `state` (number calculado), `min`, `max`, `unit` | lê o sinal de uma saída analógica ou simulador; NaN sem sinal válido |

Curto-circuito: potenciais de **classes diferentes** na mesma rede (+24 V com 0 V, L1 com L2, 24 Vcc com fase). Fontes iguais em paralelo (dois 0 V ligados) não são curto.

| Componente | Composição |
|---|---|
| Botão NA/NF | estado `momentary` + `contact` |
| Emergência | estado `toggle` `latched` + `contact` NF |
| Seletora I-0-II | estado `selector` `position` + 2 `contact` com `activeWhen` 1 e 2 |
| Disjuntor nP | estado `toggle` `on` (default true) + n `contact` NA |
| Relé térmico | estado `toggle` `tripped` + polos NF + 95-96 NF + 97-98 NA |
| Relé / contator | `load` A1-A2 + contatos NA/NF controlados por `energized` |
| Motor 3~ | `three-phase-load` com `running` e `reverse` |
| Borne / distribuidor | `bridge` |
| CLP | `plc-runtime` + estados `powered` (calculado) e `run` (toggle) |
| Simulador 0–10 V / 4–20 mA | `analog-source` + estado `value` (slider) |
| Módulo de expansão DI/DO/AI/AQ | `plc-expansion` + estado `powered` (calculado) |
| Indicador analógico | `analog-meter` + estado `value` (number calculado) |
| Módulo relé 5 V / relé de interface | `load` (IN–GND 5 V, ou A1–A2 24 V) + contatos COM/NA/NF |
| Optoacoplador | `load` na entrada (A–K, `ratedVoltage` da entrada, `polarized: true`) + `contact` C–E na saída |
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

## Regras validadas

- terminais/estados referenciados existem; `momentary`/`toggle` são boolean, `selector`/`slider` são number;
- `contact` em estado number exige `activeWhen` válido (uma das `options`);
- estado escrito por `load`/`three-phase-load` não pode ter `control` e só uma carga escreve cada estado;
- `inputVoltage` exige entradas digitais e `outputMaxCurrentMa` exige saídas digitais no mesmo behavior; `currentMa`, `maxCurrentMa` e `inputVoltage` são > 0;
- mesma `version` com conteúdo diferente é recusada pelo registry.

## Carregar em runtime

```ts
registry.register(jsonImportadoPeloUsuario); // valida e disponibiliza; nenhuma recompilação
```

Teste de referência: `packages/engine/test/simulation.test.ts` → "variante de relé carregada em runtime".
