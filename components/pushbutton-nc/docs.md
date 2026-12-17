# Botão pulsador NF

Botão momentâneo normalmente fechado. Retorna ao estado de repouso quando solto.

**Uso:** Comando de parada em um circuito virtual.

| Bornes | Função | Comportamento |
|---|---|---|
| 11 / 12 | Contato NF | Fechado em repouso; abre enquanto o botão é pressionado. |

**Estados**

- `pressed` (boolean, momentary) — Pressionado

_Origem: protótipo v0.5, tipo `nc`. Modelo lógico/didático; em equipamentos reais a identificação dos bornes varia por fabricante._
