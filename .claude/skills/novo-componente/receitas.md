# Receitas de componentes (só manifesto)

Trechos para compor `manifest.json`. Cada receita mostra **o que muda** de um componente para outro. O restante (`$schema`, `schemaVersion`, `id`, `version`, `name`, `category`, `prefix`, `description`) segue os manifestos em `components/`. Antes de copiar, confira um manifesto real do mesmo tipo: são a referência que passa na validação.

As receitas marcadas com *(testada)* foram validadas com `validate:components` e com `scripts/teste-rapido.ts` quando a skill foi criada.

## Categorias e prefixos

Use uma categoria existente (é o agrupamento do menu da bancada) e o prefixo IEC 81346 do tipo:

| Categoria | Exemplos | Prefixo |
|---|---|---|
| Alimentação | fontes CC, rede monofásica, rede trifásica | `G` |
| Comando | botões `S`, emergência `SE`, seletora `SA`, sensores e fins de curso `B` | `S`, `SE`, `SA`, `B` |
| Contatores e relés | relé auxiliar `K`, contator de potência `KM` | `K`, `KM` |
| Proteção | disjuntor `Q`, disjuntor-motor `QM`, relé térmico `FR`, fusível `F` | `Q`, `QM`, `FR`, `F` |
| Sinalização | sinaleiros, buzzer, torre luminosa | `H` |
| Cargas | motores `M`, solenoides e válvulas `Y`, resistências `E` | `M`, `Y`, `E` |
| Bornes e distribuição | bornes, barramentos, distribuidores | `X` |
| Automação | só simuladores e indicadores analógicos (`SV`, `SI`, `P`). CLP e módulos ficam fora desta skill | — |

## Aparência

- **`mount`:**
  - `din-rail` para componentes dentro do quadro (relé, contator, disjuntor, borne, fonte);
  - `panel-door` para a porta (botão, sinaleiro, seletora, emergência, indicador);
  - `free` para o campo (motor, sensor, fim de curso).
- **Tamanhos usados:**
  - sinaleiro, botão e seletora: 30×30 mm;
  - emergência: 40×40 mm;
  - relé de interface: 22,5×75 mm;
  - contator: 45×80 mm;
  - disjuntor: 18 mm por polo × 85 mm;
  - borne: 6,2×45 mm;
  - fonte 24 Vcc: 45×90 mm;
  - motor: 120×120 mm.
- **`indicatorColor`:** verde `#38c172`, vermelho `#e3342f` e amarelo/âmbar `#f6c343` são os usados hoje. Para cores novas, sugestões: azul `#3490dc`, branco `#f1f5f9`.
- **`bodyColor`:**
  - corpo escuro `#2d3748` para sinaleiros e `#3d4852` para relés e contatores;
  - corpo claro `#eceff1` para disjuntores;
  - botão verde `#1f9d55`, botão vermelho `#cc1f1a`.
- **`schematic`:**
  - sinaleiro: `{ "load": "lamp" }`;
  - bobina: padrão `coil`, sem precisar declarar;
  - outras cargas: `{ "load": "generic" }`.
  - `actuator`: `push` (botão, fim de curso), `estop`, `switch` (chave, sensor), `selector`, `breaker`, `thermal`.

## Sinaleiro / carga CC ou CA

```json
"terminals": [
  { "id": "X1", "role": "load", "description": "Alimentação — Recebe +24 V para acender.", "position": { "x": 0.5, "y": 0.08 } },
  { "id": "X2", "role": "load", "description": "Retorno — Recebe 0 V para completar o circuito.", "position": { "x": 0.5, "y": 0.92 } }
],
"states": [ { "id": "lit", "type": "boolean", "default": false, "label": "Aceso" } ],
"behaviors": [ { "type": "load", "terminals": ["X1", "X2"], "state": "lit", "ratedVoltage": 24 } ],
"appearance": { "widthMm": 30, "heightMm": 30, "mount": "panel-door", "bodyColor": "#2d3748", "indicatorState": "lit", "indicatorColor": "#3490dc" },
"schematic": { "load": "lamp" }
```

- **Versão 220 Vac:** `ratedVoltage: 220`, descrições "Fase" e "Neutro". Precisa de uma fonte monofásica no quadro (ver abaixo). *(testada)*
- **Buzzer, solenoide ou motor monofásico:** a mesma estrutura, com estado `on`/`running`, `label` adequado e `schematic.load: "generic"`.

## Botão pulsante NA / NF

```json
"states": [ { "id": "pressed", "type": "boolean", "default": false, "label": "Pressionado", "control": { "kind": "momentary" } } ],
"behaviors": [ { "type": "contact", "terminals": ["13", "14"], "normallyClosed": false, "controlledBy": "pressed" } ],
"schematic": { "actuator": "push" }
```

- **NF:** bornes `11`/`12` (ou `21`/`22`) e `normallyClosed: true`.
- **1NA+1NF:** dois `contact` controlados pelo mesmo estado.

## Chave com retenção / emergência / disjuntor

- **Chave liga/desliga:** estado `{ "id": "on", ..., "control": { "kind": "toggle" } }` + `contact` NA. `schematic.actuator: "switch"`.
- **Emergência:** estado `latched` (`toggle`, default `false`, label "Travado") + `contact` NF `11`/`12`. `schematic.actuator: "estop"`, corpo amarelo `#f6c343`, 40×40 mm.
- **Disjuntor de N polos:** estado `on` (`toggle`, **default `true`**, label "Ligado") + N `contact` NA (`1`/`2`, `3`/`4`, …). `schematic.actuator: "breaker"`.
- **Relé térmico com TRIP manual:** estado `tripped` (`toggle`). Os polos e o 95-96 são NF; o 97-98 é NA. `schematic.actuator: "thermal"`. Para desarmar sozinho por tempo, veja a receita de relé temporizador (`timer` com `latch`).

## Seletora de N posições

```json
"states": [ {
  "id": "position", "type": "number", "default": 0, "label": "Posição",
  "control": { "kind": "selector", "options": [ { "value": 1, "label": "I" }, { "value": 0, "label": "0" }, { "value": 2, "label": "II" } ] }
} ],
"behaviors": [
  { "type": "contact", "terminals": ["C", "I"],  "normallyClosed": false, "controlledBy": "position", "activeWhen": 1 },
  { "type": "contact", "terminals": ["C", "II"], "normallyClosed": false, "controlledBy": "position", "activeWhen": 2 }
],
"schematic": { "actuator": "selector" }
```

`activeWhen` precisa ser um dos `value` das `options`. O `default` é a posição de repouso.

## Relé / contator

```json
"states": [ { "id": "energized", "type": "boolean", "default": false, "label": "Bobina energizada" } ],
"behaviors": [
  { "type": "load", "terminals": ["A1", "A2"], "state": "energized", "ratedVoltage": 24 },
  { "type": "contact", "terminals": ["13", "14"], "normallyClosed": false, "controlledBy": "energized" },
  { "type": "contact", "terminals": ["21", "22"], "normallyClosed": true,  "controlledBy": "energized" }
],
"appearance": { "widthMm": 22.5, "heightMm": 75, "mount": "din-rail", "bodyColor": "#3d4852", "indicatorState": "energized", "indicatorColor": "#f6c343" }
```

- **Contator de potência:** polos `1`/`2`, `3`/`4`, `5`/`6` NA + auxiliares. Prefixo `KM`.
- **Relé com contato reversível (comum 11, NA 14, NF 12):** dois `contact` com o mesmo borne comum, `11`–`14` NA e `11`–`12` NF.
- **Bobina 220 Vac:** `ratedVoltage: 220`, com fonte monofásica.
- O estado `energized` é calculado: **sem** `control`.

## Relé temporizador TON / TOF *(testada)*

Igual a `timer-relay-24vdc-on-delay`: a bobina escreve `energized`, o `timer` escreve `output` e os contatos seguem `output`.

```json
"states": [
  { "id": "energized", "type": "boolean", "default": false, "label": "Bobina energizada" },
  { "id": "output", "type": "boolean", "default": false, "label": "Contato comutado" },
  { "id": "delay", "type": "number", "default": 5, "label": "Tempo", "control": { "kind": "slider", "min": 0.5, "max": 60, "step": 0.5, "unit": "s" } },
  { "id": "elapsed", "type": "number", "default": 0, "label": "Tempo decorrido (ms)" }
],
"behaviors": [
  { "type": "load", "terminals": ["A1", "A2"], "state": "energized", "ratedVoltage": 24 },
  { "type": "timer", "mode": "on-delay", "inputs": ["energized"], "output": "output", "presetState": "delay", "presetUnit": "s", "elapsed": "elapsed" },
  { "type": "contact", "terminals": ["15", "18"], "normallyClosed": false, "controlledBy": "output" },
  { "type": "contact", "terminals": ["15", "16"], "normallyClosed": true, "controlledBy": "output" }
]
```

- **TOF:** `"mode": "off-delay"`. **Pulso:** `"mode": "pulse"`.
- **Tempo fixo:** troque `presetState`/`presetUnit` por `"presetMs": 3000` e tire o estado `delay`.
- **Disparo por tempo com rearme manual** (relé térmico, `thermal-overload-relay`): `"latch": true` com `mode` `on-delay` e `output` num estado `toggle` (TRIP/rearme); a condição é um `toggle` "Sobrecarga simulada".
- `output` e `elapsed` são calculados: **sem** `control` (exceto o `output` com `latch`).
- No teste rápido, use passos `"advance": ms` para andar o tempo.

## Sensor digital PNP (3 fios) *(testada)*

```json
"terminals": [
  { "id": "BN", "role": "power",  "description": "Marrom — +24 V.",    "position": { "x": 0.25, "y": 0.08 } },
  { "id": "BU", "role": "power",  "description": "Azul — 0 V.",        "position": { "x": 0.5,  "y": 0.08 } },
  { "id": "BK", "role": "signal", "description": "Preto — Saída PNP: fornece +24 V ao detectar.", "position": { "x": 0.75, "y": 0.08 } }
],
"states": [ { "id": "detecting", "type": "boolean", "default": false, "label": "Detectando", "control": { "kind": "toggle" } } ],
"behaviors": [ { "type": "contact", "terminals": ["BN", "BK"], "normallyClosed": false, "controlledBy": "detecting" } ],
"appearance": { "widthMm": 30, "heightMm": 50, "mount": "free", "bodyColor": "#546e7a", "indicatorState": "detecting", "indicatorColor": "#f6c343" },
"schematic": { "actuator": "switch" }
```

- O BU fica só como borne físico. A saída depende do + chegando em BN, então o sensor sem alimentação não comuta nada.
- **Saída NF:** `normallyClosed: true`.
- **Boia, pressostato ou termostato on/off:** a mesma ideia, com contatos secos (dois bornes) no lugar dos 3 fios.

## Fim de curso 1NA+1NF *(testada)*

Estado `actuated` (`momentary`, label "Atuado"), `contact` `13`/`14` NA e `21`/`22` NF, `mount: "free"`, `schematic.actuator: "push"`.

## Fontes

- **CC** (12, 24, 48 Vcc…), igual a `power-supply-24vdc`:
  ```json
  "behaviors": [ { "type": "power-source", "positive": "L+", "negative": "M", "voltage": 12, "kind": "dc" } ]
  ```
- **Monofásica 220 Vac (fase/neutro)** *(testada)*:
  ```json
  "terminals": [ { "id": "L", "role": "power", "description": "Fase — 220 Vac.", "position": { "x": 0.333, "y": 0.92 } },
                 { "id": "N", "role": "power", "description": "Neutro — Retorno.", "position": { "x": 0.667, "y": 0.92 } } ],
  "behaviors": [ { "type": "power-source", "positive": "L", "negative": "N", "voltage": 220, "kind": "ac" } ]
  ```
  Cargas com `ratedVoltage: 220` ligam entre L e N. Uma carga de 24 V ligada nela gera falha de tensão e não liga.
- **Trifásica:** `three-phase-source` com `phases: ["L1","L2","L3"]`, `voltage` e `frequency`, como a `three-phase-supply-380vac`. Só motores trifásicos (`three-phase-load`) consomem dela.

## Eletrônica de interface (5 V ↔ 24 V)

Já existem e servem de modelo: `power-supply-5vdc`, `relay-module-5v-1ch`, `interface-relay-24vdc-1co`, `optocoupler-24v-to-5v`, `optocoupler-5v-to-24v` e `driver-uln2003` (categoria "Eletrônica de interface", prefixo `K`).
- Opto, relé e ULN são `load` na entrada, com o `ratedVoltage` do lado que comanda, mais `contact` na saída.
- Para circuitos com 5 V e 24 V, a referência comum é unir GND e M.
- LED/opto: `"polarized": true` na `load` (A no 1º borne, K no 2º); invertido não liga e gera `reverse-polarity`.
- Orçamento de corrente: `currentMa` na `load` (consumo aproximado) e `maxCurrentMa` na `power-source`. Passar do limite gera a falha `overload` (só aviso). A corrente real não é calculada: diga isso na ficha.

## Borne / barramento

```json
"behaviors": [ { "type": "bridge", "terminals": ["1", "2"] } ]
```

Para distribuidores, liste todos os bornes interligados num único `bridge`.

## Motor trifásico

```json
"states": [ { "id": "running", "type": "boolean", "default": false, "label": "Em funcionamento" },
            { "id": "reverse", "type": "boolean", "default": false, "label": "Sentido reverso" } ],
"behaviors": [ { "type": "three-phase-load", "terminals": ["U", "V", "W"], "state": "running", "reverseState": "reverse" } ]
```

## Transmissor analógico (sensor 0–10 V / 4–20 mA)

Igual a `analog-source-4-20ma`: `analog-source` com `terminals` [SIG, COM] e estado `value` com `control.kind: "slider"` (`min`, `max`, `step`, `unit`). Nomeie pelo uso real ("Transmissor de pressão 0–10 bar, 4–20 mA") e use a faixa do sinal no slider. A conversão para a unidade de engenharia é feita no programa do CLP (SCALE).

## Cenários de teste

Formato do `scripts/teste-rapido.ts`: `components`, `wires` (`"COMPONENTE.borne"`) e `steps` com `set`/`expect` (`"COMPONENTE.estado"`), `advance` (ms de tempo virtual, aplicado depois do `set`), `faults` (quantidade esperada) e `expectFault` (tipo ou trecho do texto da falha: `voltage-mismatch`, `short-circuit`, `oscillation`).

Sinaleiro novo (azul 24 Vcc): acende na fonte certa e dá falha na de 220 Vac.

```json
{ "components": [ {"id":"PS1","type":"power-supply-24vdc"}, {"id":"H1","type":"pilot-lamp-24vdc-blue"} ],
  "wires": [ ["PS1.L+","H1.X1"], ["H1.X2","PS1.M"] ],
  "steps": [ {"expect": {"H1.lit": true}, "faults": 0} ] }
```

Botão comandando um relé que acende um sinaleiro pelo contato NA:

```json
{ "components": [ {"id":"PS1","type":"power-supply-24vdc"}, {"id":"S1","type":"pushbutton-no"},
                  {"id":"K1","type":"relay-24vdc-1no1nc"}, {"id":"H1","type":"pilot-lamp-24vdc-green"} ],
  "wires": [ ["PS1.L+","S1.13"], ["S1.14","K1.A1"], ["K1.A2","PS1.M"], ["PS1.L+","K1.13"], ["K1.14","H1.X1"], ["H1.X2","PS1.M"] ],
  "steps": [ {"expect": {"K1.energized": false, "H1.lit": false}, "faults": 0},
             {"set": {"S1.pressed": true}, "expect": {"K1.energized": true, "H1.lit": true}, "faults": 0} ] }
```

Relé temporizador TON de 2 s acionado por chave:

```json
{ "components": [ {"id":"PS1","type":"power-supply-24vdc"}, {"id":"S1","type":"toggle-switch-no"},
                  {"id":"KT1","type":"timer-relay-24vdc-on-delay","states":{"delay":2}}, {"id":"H1","type":"pilot-lamp-24vdc-green"} ],
  "wires": [ ["PS1.L+","S1.13"], ["S1.14","KT1.A1"], ["KT1.A2","PS1.M"], ["PS1.L+","KT1.15"], ["KT1.18","H1.X1"], ["H1.X2","PS1.M"] ],
  "steps": [ {"set": {"S1.on": true}, "advance": 1999, "expect": {"H1.lit": false}},
             {"advance": 1, "expect": {"H1.lit": true}, "faults": 0} ] }
```

Tensão errada (carga 24 V numa fonte 220 Vac): a carga não liga e a falha aparece.

```json
{ "steps": [ {"expect": {"H2.lit": false}, "expectFault": "voltage-mismatch"} ] }
```
