# Relé auxiliar 2NA+2NF (bobina 5 a 220 V)

Relé auxiliar independente, com bobina universal (5 a 220 V) e quatro contatos auxiliares (2 NA + 2 NF).

**Uso:** Retenção lógica, intertravamento, multiplicação de contatos e sinalização.

| Bornes | Função | Comportamento |
|---|---|---|
| A1 | Entrada da bobina | Entrada de tensão (fase ou +) para energizar a bobina. |
| A2 | Retorno da bobina | Retorno (neutro ou 0 V); junto com A1 permite energizar a bobina. |
| 13 / 14 | Contato auxiliar NA | Aberto com a bobina desenergizada; fecha quando energizada. |
| 21 / 22 | Contato auxiliar NF | Fechado com a bobina desenergizada; abre quando energizada. |
| 31 / 32 | Contato auxiliar NF | Fechado com a bobina desenergizada; abre quando energizada. |
| 43 / 44 | Contato auxiliar NA | Aberto com a bobina desenergizada; fecha quando energizada. |

> **Bobina universal:** aciona com qualquer tensão da bancada (5 V, 24 V, 220 V, CC ou CA). Por isso ligar na tensão "errada" não gera falha; num componente real, use a tensão da bobina comprada.

**Estados**

- `energized` (boolean, calculado pela engine) — Bobina energizada

**Consumo declarado:** ~36 mA na bobina (`currentMa`). Entra no orçamento de corrente (docs/COMPONENT-SDK.md): passar do limite gera a falha `overload` (só aviso, nada desliga).

_Modelo lógico/didático; em equipamentos reais a identificação dos bornes varia por fabricante._
