# ADR 0007 — Temporizadores declarativos em tempo virtual

**Status:** aceito · 2026-12-18

## Contexto
Relé temporizador (TON/TOF) e relé térmico que desarma sozinho precisavam de tempo fora do CLP. A engine já tinha tempo virtual (`advance(ms)`, ADR 0003), usado só pela varredura dos CLPs. O AGENTS.md exige que o comportamento venha de behaviors primitivos no manifesto, sem a engine conhecer "relé temporizador" ou "térmico".

## Decisão
- Um único behavior genérico **`timer`** com `mode` `on-delay` | `off-delay` | `pulse` (semântica IEC 61131-3 de TON/TOF/TP). Entrada = E dos estados boolean de `inputs`; saída = um estado boolean (`output`), escrito só por ele. Tempo por `presetMs` fixo ou por `presetState` (estado number controlável, ajuste por instância) com `presetUnit`. Tempo decorrido opcional em `elapsed` (number calculado).
- **Contatos continuam sendo `contact`** controlados pelo `output`: o temporizador não conhece bornes. Relé temporizador = `load` + `timer` + `contact`, só manifesto.
- **Avaliação dentro do solver**, como uma carga: a cada iteração lê a condição e o tempo atual e propõe a saída. O registro interno (início da contagem, borda, disparo) fica fora do snapshot. A saída só muda por condição (na hora) ou por vencimento; nunca alterna sozinha, então não cria oscilação.
- **Vencimentos são eventos agendados** em `advance`: o laço escolhe o menor entre o próximo vencimento de temporizador e a próxima varredura de CLP, ajusta `now` para esse instante exato e resolve. No mesmo instante, temporizador antes da varredura. Ao final de `advance`, se algum temporizador estava contando, resolve de novo para atualizar `elapsed` (o valor é arredondado para ms inteiros). Assim um `advance(4000)` e quatrocentos `advance(10)` geram os mesmos eventos.
- **`latch`** (só `on-delay`) para o relé térmico: ao completar, liga `output` e não desliga. O estado precisa ter `control` `toggle`, que serve de TRIP manual e de rearme. É a única exceção à regra "estado escrito pela engine não tem control", e é validada no registry.
- **Relé térmico por tempo:** como a simulação é lógica (sem corrente), a sobrecarga vira um `toggle` `overload` no próprio relé, com `tripDelay` ajustável. O manifesto `thermal-overload-relay` foi para 1.2.0, com os estados novos e defaults que preservam o comportamento antigo.

## Alternativas descartadas
- **Scheduler genérico de callbacks** ou expressões no manifesto: viola o princípio 2 (manifesto declarativo) e complica o determinismo.
- **Behaviors separados `ton`/`tof`/`tp`:** três schemas quase iguais; `mode` é suficiente.
- **Sobrecarga no motor:** os componentes só se enxergam pelas redes elétricas; o relé não teria como ler um estado do motor.
- **Detectar "polos energizados" com `three-phase-load` nos bornes 2/4/6:** funcionaria na engine, mas a UI e o esquema tratam `three-phase-load` como motor (face girando, símbolo M). Fica como evolução (um behavior de sensoriamento sem semântica de carga).

## Consequências
- Testes de tempo exatos e reprodutíveis, sem relógio real.
- A UI desenha a contagem de qualquer `timer` com `elapsed` (decorrido / ajuste), sem conhecer o tipo do componente; a altura da face cresce com os controles.
- `elapsed` muda a cada `advance` enquanto conta: gera eventos `onChange` frequentes. O worker da UI limita a publicação de frames (~30 ms).
- O térmico desarma mesmo com o motor parado, se o usuário ligar a sobrecarga. Documentado na ficha.
- Ficam para depois: modo cíclico (pisca-pisca), estrela-triângulo num componente só (precisa de um contato "energizado E NÃO temporizado" sem borne intermediário), curva de disparo por classe e tempo de resfriamento.
