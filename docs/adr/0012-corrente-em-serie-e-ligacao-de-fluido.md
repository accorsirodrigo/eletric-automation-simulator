# ADR 0012 — Corrente medida em série e ligação de fluido entre componentes

## Contexto
Simular uma bomba d'água pede que um relé de sobrecarga reaja à corrente dela e que ela encha uma caixa que é outro componente. A engine é lógica (ADR 0007) e um componente só enxergava os próprios estados.

## Decisão
- `current-sensor`: para cada caminho (contato ou ponte do próprio componente), as redes são remontadas com o caminho aberto; a corrente é a soma do consumo declarado das cargas que deixam de ser alimentadas. Sem resistências: ramo em paralelo ao caminho leva a leitura a zero.
- O consumo pode vir de um estado (`load.currentState`, em A).
- `flow-source`/`flow-sink`: o "cano" é um fio comum entre dois bornes de fluido; há vazão se a fonte ativa está na mesma rede.
- `process.adjustable` permite um slider na própria variável; a integração continua do novo valor.

## Consequências
- Só cargas monofásicas/CC (`load`) declaram corrente; motor trifásico não é medido.
- O esquema elétrico exportado não desenha o cano; a bancada o mostra como um fio comum.
- Não há vazão real, pressão nem sentido do fluido.
