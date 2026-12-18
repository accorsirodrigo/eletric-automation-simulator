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
| `power-source` | `positive`, `negative`, `voltage`, `kind` | potenciais CC (+ / −) |
| `three-phase-source` | `phases[3]`, `voltage`, `frequency?` | três potenciais de fase, sequência L1→L2→L3 |
| `load` | `terminals[2]`, `state`, `ratedVoltage?` | `state=true` quando liga + e − da mesma fonte CC |
| `three-phase-load` | `terminals[3]`, `state`, `reverseState?` | `state=true` com 3 fases distintas da mesma fonte; `reverseState=true` se a sequência estiver invertida |
| `contact` | `terminals[2]`, `normallyClosed`, `controlledBy`, `activeWhen?` | conduz conforme estado (boolean, ou number == `activeWhen`) |
| `bridge` | `terminals[]` | ligação interna fixa |
| `analog-source` | `signal` (`voltage`/`current`), `terminals` [SIG, COM], `state` | sinal analógico lido por entradas AI (não é potencial elétrico) |
| `plc-runtime` | `supply`, `poweredState`, `runState`, `digitalInputs[]`, `digitalOutputs[]`, `analogInputs[]`, `analogOutputs[]?`, `expansion?`, `memoryBits`, `memoryWords?`, `timers`, `counters?`, `pidLoops?`, `scanTimeMs`, `languages`, `modbus?` | controlador programável (ver [PLC.md](PLC.md)); o programa fica na instância do projeto |
| `plc-expansion` | `poweredState`, `outputSupply?`, `analogCommon?`, `digitalInputs[]?`, `digitalOutputs[]?`, `analogInputs[]?`, `analogOutputs[]?` | módulo de expansão; endereços locais no manifesto, globais na CPU onde a instância está acoplada (`expansionOf`, `slot`) |
| `analog-meter` | `signal`, `terminals` [SIG, COM], `state` (number calculado), `min`, `max`, `unit` | lê o sinal de uma saída analógica ou simulador; NaN sem sinal válido |
| `process` | `model` (`integrator`/`first-order`), `state` (number calculado), `min`, `max`, `unit`, `inputs[]` (`state?`, `min?`, `max?`, `gain`, `label?`), `timeConstantS?`, `base?`, `label?` | processo simulado integrado no tempo virtual (ver abaixo) |
| `analog-transmitter` | `signal`, `terminals` [SIG, COM], `state` (number), `rangeMin`, `rangeMax`, `outMin`, `outMax` | converte um estado number em sinal 0–10 V / 4–20 mA lido por AI ou indicador |
| `threshold` | `input` (number), `state` (boolean calculado), `mode` (`above`/`below`), `at` (número ou id de estado number), `hysteresis?` | chave de limiar com histerese; combine com `contact` |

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
| Optoacoplador | `load` na entrada (A–K, `ratedVoltage` da entrada) + `contact` C–E na saída |
| Tanque simulado | `process` integrador (`level`) + `load` da bomba/válvula ou `analog-meter` da válvula proporcional como entradas + `threshold` + `contact` (LSL/LSH) + `analog-transmitter` (LT) |
| Forno simulado | `process` de 1ª ordem (`temperature`, τ, `base` = ambiente) + `load` (SSR) e `analog-meter` 0–10 V como entradas + `threshold` com `at` em slider + `contact` NA/NF (termostato) + `analog-transmitter` (TT) |
| Driver ULN2003 | por canal: `load` (INn–GND 5 V) + `contact` (OUTn–GND), saída em coletor aberto |

## Processos simulados

O behavior `process` guarda uma variável física (nível, temperatura, pressão) num estado number **calculado** e a integra no tempo virtual, em subpassos fixos de 50 ms numa grade absoluta (resultado idêntico com `advance` em pedaços ou de uma vez — ver [ADR 0007](adr/0007-processos-simulados.md)).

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

## Regras validadas

- terminais/estados referenciados existem; `momentary`/`toggle` são boolean, `selector`/`slider` são number;
- `contact` em estado number exige `activeWhen` válido (uma das `options`);
- estado escrito por `load`/`three-phase-load`/`threshold`/`process`/`analog-meter` não pode ter `control` e só um behavior escreve cada estado;
- `process`: faixa válida, `first-order` exige `timeConstantS`, entradas number precisam de faixa; `analog-transmitter` e `threshold` leem estados number;
- mesma `version` com conteúdo diferente é recusada pelo registry.

## Carregar em runtime

```ts
registry.register(jsonImportadoPeloUsuario); // valida e disponibiliza; nenhuma recompilação
```

Teste de referência: `packages/engine/test/simulation.test.ts` → "variante de relé carregada em runtime".
