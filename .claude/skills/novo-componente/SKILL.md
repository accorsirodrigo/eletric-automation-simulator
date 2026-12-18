---
name: novo-componente
description: Cria um componente físico novo do QuadroLab (sinaleiro, botão, chave, contator, relé, relé temporizador TON/TOF, disjuntor, relé térmico, borne, sensor de contato, fonte, carga) como manifest.json + docs.md em components/, entrevistando o usuário sobre descrição, aplicação, alimentação, bornes e acionamento. Use quando pedirem para criar, adicionar ou modelar um componente/peça/dispositivo novo para a bancada. Não cria CLP, relé programável, Arduino nem nada que exija código novo na engine.
---

# Criar um componente físico novo (só manifesto)

No QuadroLab, um componente é **declarativo**: `components/<id>/manifest.json` + `docs.md`. A engine e a UI não conhecem tipos; o comportamento vem da combinação de *behaviors* primitivos. Esta skill cria componentes que se resolvem **só com manifesto**, sem tocar em código.

Antes de começar, leia `AGENTS.md` e `docs/COMPONENT-SDK.md`. As receitas prontas estão em [receitas.md](receitas.md).

## 1. Escopo: o que dá e o que não dá

**Dá** (composição dos behaviors existentes):
- **Sinalização e cargas simples:** sinaleiros, buzzers, solenoides, motores monofásicos. Usam `load`, que acende ou liga quando os dois bornes recebem + e − da **mesma fonte**.
- **Comando:** botões NA/NF, cogumelo de emergência, chaves liga/desliga, seletoras de N posições, fins de curso, pedais. Usam estado `momentary`/`toggle`/`selector` + `contact`.
- **Contatores e relés:** relés e contatores com qualquer combinação de contatos NA/NF. Usam `load` na bobina e `contact` controlado pelo estado da bobina.
- **Proteção com acionamento manual:** disjuntores, seccionadoras, relé térmico com TRIP manual. Usam `toggle` + `contact`.
- **Tempo:** relé temporizador com retardo na energização (TON) ou na desenergização (TOF), temporizador de pulso, relé térmico que desarma sozinho depois de um tempo de sobrecarga (rearme manual). Usam `timer` (ver a receita e `docs/COMPONENT-SDK.md`).
- **Distribuição:** bornes, barramentos, pontes. Usam `bridge`.
- **Fontes:** CC de qualquer tensão, ou CA monofásica com L/N. Usam `power-source`, com `kind` `dc` ou `ac`. Fonte trifásica usa `three-phase-source`.
- **Motores trifásicos:** usam `three-phase-load`, com sentido de giro.
- **Sensores digitais simples** (indutivo/capacitivo/fotoelétrico PNP, boia, pressostato, termostato on/off): o "detectando" vira um estado `toggle`/`momentary` que fecha um `contact` entre o + e a saída.
- **Transmissores e indicadores analógicos** 0–10 V / 4–20 mA: usam `analog-source` (slider) e `analog-meter`.
- **Processos simulados** (tanque, forno, vaso de pressão): `process` (integrador ou 1ª ordem) com entradas vindas de `load`/`analog-meter`/slider do próprio componente, `analog-transmitter` para o sinal e `threshold` + `contact` para chaves de nível/termostato. Veja os `components/process-*` e a seção "Processos simulados" do SDK.

**Não dá. Recuse com educação e explique o motivo:**
- **CLP, relé programável (LOGO!, Zelio…), Arduino, ESP32, módulos de CLP:** exigem programa e runtime. O CLP genérico já existe e é especial; esta skill não usa `plc-runtime` nem `plc-expansion`.
- **Tempo que o `timer` não cobre:** temporizador cíclico (pisca-pisca), estrela-triângulo num componente só, multifunção com seleção de modo, curva de disparo por corrente. Sugira um TON/TOF simples, a temporização no CLP do quadro, ou registrar o pedido no `docs/ROADMAP.md`.
- **Lógica, medição ou proteção automática:** contadores, inversores, soft-starters, relé de falta de fase, monitor de tensão, multimedidor de energia, DPS/DR que atuam sozinhos.
- **Cargas entre duas fases da fonte trifásica** (bobina 380 Vac entre L1 e L2): `load` só fecha com + e − de uma mesma fonte. Ofereça a alternativa: uma **fonte monofásica** (`power-source` `kind: "ac"`, bornes L/N) e a carga em 220 Vac.
- **Grandezas elétricas** (corrente, potência, impedância): a simulação é lógica.

Na dúvida, cheque se cada função do componente vira um dos behaviors da tabela do `docs/COMPONENT-SDK.md`. Se alguma parte só funcionaria com código novo, ela está fora do escopo. Diga isso ao usuário antes de escrever qualquer arquivo e ofereça a parte que dá para fazer.

## 2. Entrevista (pergunte antes de criar)

Use a ferramenta de perguntas (AskUserQuestion) quando houver, ou pergunte no chat. Faça **poucas perguntas por vez** e não invente o que o usuário não disse.

**Comece sempre por estas três:**
1. **Descrição:** o que é o componente? Peça fabricante e modelo, se for uma referência real.
2. **Aplicação:** onde e para que é usado no quadro? Por exemplo: "indicar motor ligado", "parada de emergência da linha 2".
3. **Tensão de alimentação:** do comando, da bobina ou da carga. Os valores comuns são 24 Vcc, 12 Vcc, 220 Vac monofásico e 380 Vac trifásico.
   - Explique que a carga só energiza numa fonte da **mesma tensão**. Com `ratedVoltage`, a ligação errada aparece como falha na bancada ("carga de 24 V ligada em fonte de 220 V") e a carga não liga.
   - Confira se já existe uma fonte dessa tensão em `components/`. Se não existir, ofereça criar a fonte também (outro componente só de manifesto).

**Depois, conforme o tipo**, esclareça só o que estiver faltando:
- **Bornes:** identificação real (13/14, 21/22, A1/A2, X1/X2, 95/96, L/N, BN/BK/BU…), quantos contatos NA e NF, e se há comum, como na seletora.
- **Acionamento:**
  - pulsante (volta sozinho): `momentary`;
  - com retenção ou trava: `toggle`;
  - várias posições: `selector`, com os rótulos e o valor de repouso;
  - por bobina: `load` + `contact`;
  - sem acionamento: `bridge` ou carga pura.
- **Estado inicial:** por exemplo, disjuntor fechado (`default: true`) ou emergência destravada.
- **Indicação visual:** existe LED ou lâmpada? De que cor? Qual estado acende?
- **Montagem e tamanho:** `din-rail` (dentro do quadro), `panel-door` (frontal: botões, sinaleiros) ou `free`. Largura e altura em mm, se o usuário souber.
- **Categoria e prefixo:** use uma das categorias existentes e o prefixo IEC 81346, conforme [receitas.md](receitas.md#categorias-e-prefixos).

**Feche com uma proposta** antes de escrever os arquivos e peça confirmação:
- tabela de bornes (id, papel, descrição);
- estados (id, tipo, controle, default);
- behaviors;
- aparência;
- `id` e `name` sugeridos.

## 3. Criar os arquivos

1. **`id`:** kebab-case, descritivo e estável, sem acento. O padrão é `<tipo>-<variação>-<tensão>`, por exemplo `pilot-lamp-24vdc-blue`, `relay-24vdc-2no2nc`, `limit-switch-1no1nc`, `power-supply-12vdc`. Confira se não existe pasta com esse nome.
2. **`components/<id>/manifest.json`:** siga a estrutura dos manifestos existentes e as receitas.
   - `"$schema": "../../schemas/component-manifest.v1.json"`, `"schemaVersion": 1`, `"version": "1.0.0"`.
   - `name` e `description` em português. Inclua a tensão no nome, como em "Sinaleiro azul 24 Vcc".
   - Cada borne com `role` (`power`, `coil`, `contact`, `load`, `passthrough`, `signal`) e com `description` no formato `"Função — Comportamento."`. Esse texto aparece na ficha ⓘ e no esquema.
   - `position` de cada borne com `x`/`y` entre 0 e 1. A convenção é entrada em cima (`y: 0.08`) e saída embaixo (`y: 0.92`), com `x` distribuído por `(i+1)/(n+1)` na fileira e os dois bornes de um mesmo contato na mesma coluna (como 13 em cima e 14 embaixo).
   - Estados com `label` curto. Estado calculado pela engine (escrito por `load`/`three-phase-load`) **não** tem `control`.
   - `ratedVoltage` em toda `load`, igual à tensão da fonte esperada.
   - `currentMa` em toda `load` com o consumo aproximado (ex.: sinaleiro 24 V ~20 mA) e `maxCurrentMa` em fontes; `polarized: true` em LED/opto. Ver "Regras elétricas" em `docs/COMPONENT-SDK.md`.
   - `appearance`, com `indicatorState`/`indicatorColor` quando houver LED, e `schematic` (`load: lamp|coil|generic`, `actuator: push|estop|switch|selector|breaker|thermal`) para o símbolo certo no esquema elétrico.
3. **`components/<id>/docs.md`:** a ficha ⓘ, no formato dos existentes:
   - título e descrição;
   - **Uso:** a aplicação informada pelo usuário;
   - tabela `Bornes | Função | Comportamento`;
   - **Estados**;
   - linha final sobre ser um modelo lógico/didático. Se for baseado num modelo real, cite o fabricante e diga que a identificação dos bornes pode variar.

Não edite código, schema, `prototype/` nem outros manifestos. Se parecer necessário, o componente está fora do escopo (volte à seção 1).

## 4. Validar e testar

1. `npm run validate:components`: o componente precisa aparecer com ✓.
2. **Teste de comportamento** com o script desta skill. Escreva um cenário em `/tmp` (não commitar) que ligue o componente numa fonte, acione os estados e confira o resultado:
   ```
   npx tsx .claude/skills/novo-componente/scripts/teste-rapido.ts /tmp/cenario-<id>.json
   ```
   Cubra:
   - o caso normal (carga liga, contato NA fecha, NF abre);
   - o repouso;
   - quando houver `ratedVoltage`, a ligação na tensão errada, que deve gerar falha com a carga desligada (use `"expectFault": "voltage-mismatch"`).

   O formato do cenário está no topo do script e há exemplos em [receitas.md](receitas.md#cenarios-de-teste).
3. `npm run check` completo antes de concluir. Informe o que de fato rodou.

## 5. Entregar

- Adicione uma linha ao `CHANGELOG.md` na seção "Não publicado" (crie a subseção "Componentes" se não existir). O README só muda se surgir categoria ou capacidade nova.
- Mostre ao usuário o resumo: bornes, estados, como acionar na bancada e o resultado dos testes.
- **Commit, push e PR só com pedido explícito** (AGENTS.md). Se o usuário pedir, use uma branch `feat/componente-<id>` e abra o PR para a `main`, sem fazer merge.
