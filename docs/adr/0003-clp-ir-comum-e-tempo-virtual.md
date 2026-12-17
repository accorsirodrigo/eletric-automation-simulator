# ADR 0003 — CLP com IR comum e tempo virtual

**Status:** aceito · 2026-12-17

## Contexto
O protótipo 0.5 tinha um CLP com Ladder embutido na UI e temporização pelo relógio do navegador (`performance.now`), o que torna testes não determinísticos. Queremos várias linguagens (Ladder, ST, depois FBD/SFC/C#) no mesmo CLP.

## Decisão
- `@quadrolab/plc` define uma **IR** (expressões booleanas/numéricas + instruções assign/set/reset/timer/if). Cada linguagem é um compilador para a IR; o runtime só conhece IR.
- O programa é **dado do projeto** (por instância de CLP), nunca do manifesto. O manifesto declara capacidades: I/O, memórias, temporizadores, linguagens, tempo de varredura.
- A engine tem **tempo virtual** (`advance(ms)`); o CLP varre a cada `scanTimeMs` desse tempo. Nenhum relógio real dentro da engine.
- I/O elétrico pelo behavior `plc-runtime`: entradas leem potencial da rede, saídas PNP conectam Q ao L+; analógicas leem `analog-source` (sinal lógico, não potencial).
- Programa inválido nunca entra em execução (erro de compilação com linha/rede).

## Consequências
- Testes de temporização exatos e reprodutíveis.
- A UI/CLI decide como o tempo anda (tempo real, acelerado, passo a passo).
- C# não cabe na IR: terá runtime próprio que implementa a mesma interface de scan (entradas → saídas).
