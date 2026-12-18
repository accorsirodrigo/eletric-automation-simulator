# Relé auxiliar 24 Vcc 1NA+1NF

Relé auxiliar independente, com uma bobina virtual de 24 Vcc e dois contatos auxiliares.

**Uso:** Retenção lógica, intertravamento, multiplicação de contatos e sinalização.

| Bornes | Função | Comportamento |
|---|---|---|
| A1 | Positivo da bobina | Entrada de +24 V para energizar a bobina. |
| A2 | Retorno da bobina | Retorno 0 V; junto com A1 permite energizar a bobina. |
| 13 / 14 | Contato auxiliar NA | Aberto com a bobina desenergizada; fecha quando energizada. |
| 21 / 22 | Contato auxiliar NF | Fechado com a bobina desenergizada; abre quando energizada. |

**Estados**

- `energized` (boolean, calculado pela engine) — Bobina energizada

> K1, K2 etc. são identificadores de relés distintos. Não são bornes nem contatos automaticamente vinculados a um contator KM.

**Consumo declarado:** ~21 mA na bobina (`currentMa`). Entra no orçamento de corrente (docs/COMPONENT-SDK.md): passar do limite gera a falha `overload` (só aviso, nada desliga).

_Origem: protótipo v0.5, tipo `relay`. Modelo lógico/didático; em equipamentos reais a identificação dos bornes varia por fabricante._
