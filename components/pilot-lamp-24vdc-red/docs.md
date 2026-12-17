# Sinaleiro vermelho 24 Vcc

Sinaleiro de 24 Vcc virtual.

**Uso:** Indicar motor ligado, presença de comando ou alarme.

| Bornes | Função | Comportamento |
|---|---|---|
| X1 | Alimentação positiva | Recebe +24 V para acender o sinaleiro. |
| X2 | Retorno | Recebe 0 V para completar o circuito virtual. |

**Estados**

- `lit` (boolean, calculado pela engine) — Aceso

_Origem: protótipo v0.5, tipo `lamp`. Modelo lógico/didático; em equipamentos reais a identificação dos bornes varia por fabricante._
