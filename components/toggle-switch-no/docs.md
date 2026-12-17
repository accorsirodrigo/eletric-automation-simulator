# Chave liga/desliga NA (mantida)

Chave de comando mantida. Alterna entre ligado e desligado a cada acionamento.

**Uso:** Manter uma entrada digital acionada sem segurar o botão.

| Bornes | Função | Comportamento |
|---|---|---|
| 13 / 14 | Contato NA mantido | Aberto em OFF; fechado em ON. |

**Estados**

- `on` (boolean, toggle) — Ligada

_Origem: protótipo v0.5, tipo `toggle`. Modelo lógico/didático; em equipamentos reais a identificação dos bornes varia por fabricante._
