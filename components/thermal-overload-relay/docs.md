# Relé térmico de sobrecarga

Relé térmico virtual. Desarma sozinho depois do **tempo de disparo** com a **sobrecarga simulada** ligada, ou na hora pelo TRIP manual. O rearme é manual: desligue o TRIP.

**Uso:** proteção de sobrecarga de motor e sinalização de falha (95-96 no comando do contator, 97-98 no sinaleiro de falha).

| Bornes | Função | Comportamento |
|---|---|---|
| 1 / 2 | Polo 1 | 1: entrada; 2: saída. Conduz em estado normal. |
| 3 / 4 | Polo 2 | 3: entrada; 4: saída. Conduz em estado normal. |
| 5 / 6 | Polo 3 | 5: entrada; 6: saída. Conduz em estado normal. |
| 95 / 96 | Contato NF | Fechado em estado normal; abre ao disparar. |
| 97 / 98 | Contato NA | Aberto em estado normal; fecha ao disparar. |

**Estados**

- `tripped` (boolean, toggle) — TRIP / rearme. Ligue para disparar na hora; desligue para rearmar.
- `overload` (boolean, toggle) — sobrecarga simulada (a corrente passou do ajuste).
- `tripDelay` (number, slider 1–60 s) — tempo de disparo com sobrecarga, por instância.
- `overloadElapsed` (number, calculado) — tempo em sobrecarga, em ms, mostrado na face.

**Como funciona o disparo por tempo**

1. Ligue **Sobrecarga simulada**: a contagem começa.
2. Se a sobrecarga sumir antes do tempo, a contagem zera e o relé não desarma.
3. Ao completar o tempo, `tripped` liga: os polos abrem, 95-96 abre e 97-98 fecha. O relé **continua desarmado** mesmo sem sobrecarga.
4. Rearme desligando o TRIP. Se a sobrecarga ainda estiver ligada, a contagem recomeça e o relé desarma de novo depois do tempo.

> **Simplificação.** A simulação é lógica: não calcula corrente, curva de disparo (classe 10/20/30) nem temperatura. A "sobrecarga" é um comando seu, e a engine não confere se o motor está mesmo ligado pelos polos; ligue-a com o motor girando para um cenário realista. O tempo é fixo (ajuste `tripDelay`), não depende de quantas vezes a corrente passou do ajuste, e não há tempo de resfriamento antes do rearme.

_Origem: protótipo v0.5, tipo `overload`. Versão 1.2.0 acrescentou o disparo por tempo; projetos antigos continuam iguais (sobrecarga desligada por padrão). Modelo lógico/didático; em equipamentos reais a identificação dos bornes varia por fabricante._
