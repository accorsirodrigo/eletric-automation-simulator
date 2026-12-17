# Disjuntor motor 3P

Disjuntor motor virtual com três polos e comando manual.

**Uso:** Representar seccionamento e continuidade de alimentação no circuito virtual.

| Bornes | Função | Comportamento |
|---|---|---|
| 1 / 2 | Polo 1 | 1: entrada; 2: saída. Fechado em ON e aberto em OFF. |
| 3 / 4 | Polo 2 | 3: entrada; 4: saída. Fechado em ON e aberto em OFF. |
| 5 / 6 | Polo 3 | 5: entrada; 6: saída. Fechado em ON e aberto em OFF. |

**Estados**

- `on` (boolean, toggle) — Ligado

> O simulador não calcula sobrecorrente, curva de disparo, capacidade de interrupção ou dimensionamento.

_Origem: protótipo v0.5, tipo `motorbreaker`. Modelo lógico/didático; em equipamentos reais a identificação dos bornes varia por fabricante._
