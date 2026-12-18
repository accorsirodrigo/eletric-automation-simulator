# Relé auxiliar 24 Vcc 2NA+2NF

Relé auxiliar independente, com uma bobina virtual de 24 Vcc e quatro contatos auxiliares (2 NA + 2 NF).

**Uso:** Retenção lógica, intertravamento, multiplicação de contatos e sinalização.

| Bornes | Função | Comportamento |
|---|---|---|
| A1 | Positivo da bobina | Entrada de +24 V para energizar a bobina. |
| A2 | Retorno da bobina | Retorno 0 V; junto com A1 permite energizar a bobina. |
| 13 / 14 | Contato auxiliar NA | Aberto com a bobina desenergizada; fecha quando energizada. |
| 21 / 22 | Contato auxiliar NF | Fechado com a bobina desenergizada; abre quando energizada. |
| 31 / 32 | Contato auxiliar NF | Fechado com a bobina desenergizada; abre quando energizada. |
| 43 / 44 | Contato auxiliar NA | Aberto com a bobina desenergizada; fecha quando energizada. |

**Estados**

- `energized` (boolean, calculado pela engine) — Bobina energizada

> A bobina só energiza em fonte de 24 Vcc. Ligada em outra tensão, a bancada mostra falha e o relé não atua.

**Consumo declarado:** ~36 mA na bobina (`currentMa`). Entra no orçamento de corrente (docs/COMPONENT-SDK.md): passar do limite gera a falha `overload` (só aviso, nada desliga).

_Modelo lógico/didático; em equipamentos reais a identificação dos bornes varia por fabricante._
