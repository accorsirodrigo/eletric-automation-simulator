# Relé auxiliar 1NA+1NF (bobina 5 a 220 V)

Relé auxiliar independente, com bobina universal (5 a 220 V) e dois contatos auxiliares.

**Uso:** Retenção lógica, intertravamento, multiplicação de contatos e sinalização.

| Bornes | Função | Comportamento |
|---|---|---|
| A1 | Entrada da bobina | Entrada de tensão (fase ou +) para energizar a bobina. |
| A2 | Retorno da bobina | Retorno (neutro ou 0 V); junto com A1 permite energizar a bobina. |
| 13 / 14 | Contato auxiliar NA | Aberto com a bobina desenergizada; fecha quando energizada. |
| 21 / 22 | Contato auxiliar NF | Fechado com a bobina desenergizada; abre quando energizada. |

> **Bobina universal:** aciona com qualquer tensão da bancada (5 V, 24 V, 220 V, CC ou CA). Por isso ligar na tensão "errada" não gera falha; num componente real, use a tensão da bobina comprada.

**Estados**

- `energized` (boolean, calculado pela engine) — Bobina energizada

> K1, K2 etc. são identificadores de relés distintos. Não são bornes nem contatos automaticamente vinculados a um contator KM.

**Consumo declarado:** ~21 mA na bobina (`currentMa`). Entra no orçamento de corrente (docs/COMPONENT-SDK.md): passar do limite gera a falha `overload` (só aviso, nada desliga).

_Origem: protótipo v0.5, tipo `relay`. Modelo lógico/didático; em equipamentos reais a identificação dos bornes varia por fabricante._
