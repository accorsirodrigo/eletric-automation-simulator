# Relé térmico de sobrecarga

Relé térmico virtual. Simula a abertura dos polos e a alteração dos contatos auxiliares por disparo manual.

**Uso:** Representar a lógica de sobrecarga de um motor e a sinalização de falha.

| Bornes | Função | Comportamento |
|---|---|---|
| 1 / 2 | Polo 1 | 1: entrada; 2: saída. Conduz em estado normal. |
| 3 / 4 | Polo 2 | 3: entrada; 4: saída. Conduz em estado normal. |
| 5 / 6 | Polo 3 | 5: entrada; 6: saída. Conduz em estado normal. |
| 95 / 96 | Contato NF | Fechado em estado normal; abre ao disparar. |
| 97 / 98 | Contato NA | Aberto em estado normal; fecha ao disparar. |

**Estados**

- `tripped` (boolean, toggle) — TRIP

> Não calcula corrente, tempo de disparo ou temperatura. Os polos abrem no modelo ao acionar TRIP.

_Origem: protótipo v0.5, tipo `overload`. Modelo lógico/didático; em equipamentos reais a identificação dos bornes varia por fabricante._
