# Disjuntor monopolar

Disjuntor virtual com 1 polo(s) acionado(s) em conjunto.

**Uso:** Representar seccionamento e continuidade de alimentação no circuito virtual.

| Bornes | Função | Comportamento |
|---|---|---|
| 1 / 2 | Polo 1 | 1: entrada; 2: saída. Fechado em ON e aberto em OFF. |

**Estados**

- `on` (boolean, toggle) — Ligado

> O simulador não calcula sobrecorrente, curva de disparo, capacidade de interrupção ou dimensionamento.

_Origem: protótipo v0.5, tipo `breaker1`. Modelo lógico/didático; em equipamentos reais a identificação dos bornes varia por fabricante._
