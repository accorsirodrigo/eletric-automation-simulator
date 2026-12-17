# Botão pulsador NA

Botão momentâneo normalmente aberto. Retorna ao estado de repouso quando solto.

**Uso:** Comando de partida ou pulso em uma entrada digital.

| Bornes | Função | Comportamento |
|---|---|---|
| 13 / 14 | Contato NA | Aberto em repouso; fecha enquanto o botão é pressionado. |

**Estados**

- `pressed` (boolean, momentary) — Pressionado

_Origem: protótipo v0.5, tipo `no`. Modelo lógico/didático; em equipamentos reais a identificação dos bornes varia por fabricante._
