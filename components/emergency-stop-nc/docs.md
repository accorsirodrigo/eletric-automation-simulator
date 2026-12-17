# Botão de emergência NF (com retenção)

Botão de emergência virtual com retenção. Um toque trava; outro libera.

**Uso:** Representar a interrupção lógica do circuito de comando.

| Bornes | Função | Comportamento |
|---|---|---|
| 11 / 12 | Contato NF | Fechado quando liberado; abre e permanece aberto quando travado. |

**Estados**

- `latched` (boolean, toggle) — Travado

> Simula somente um contato NF. Não representa um circuito de segurança certificado ou seus requisitos de rearme.

_Origem: protótipo v0.5, tipo `emergency`. Modelo lógico/didático; em equipamentos reais a identificação dos bornes varia por fabricante._
