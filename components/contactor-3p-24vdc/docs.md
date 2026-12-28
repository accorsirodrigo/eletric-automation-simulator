# Contator tripolar 1NA+1NF (bobina 5 a 220 V)

Contator virtual com 3 polos principais, bobina universal (5 a 220 V) e dois contatos auxiliares.

**Uso:** Manobra de cargas e circuitos de comando, retenção e intertravamento.

| Bornes | Função | Comportamento |
|---|---|---|
| A1 | Entrada da bobina | Entrada de tensão (fase ou +) para energizar a bobina. |
| A2 | Retorno da bobina | Retorno (neutro ou 0 V); junto com A1 permite energizar a bobina. |
| 13 / 14 | Contato auxiliar NA | Aberto com a bobina desenergizada; fecha quando energizada. |
| 21 / 22 | Contato auxiliar NF | Fechado com a bobina desenergizada; abre quando energizada. |
| 1 / 2 | Contato principal · polo 1 | 1: entrada; 2: saída. Aberto com a bobina desenergizada; fecha quando energizada. |
| 3 / 4 | Contato principal · polo 2 | 3: entrada; 4: saída. Aberto com a bobina desenergizada; fecha quando energizada. |
| 5 / 6 | Contato principal · polo 3 | 5: entrada; 6: saída. Aberto com a bobina desenergizada; fecha quando energizada. |

> **Bobina universal:** aciona com qualquer tensão da bancada (5 V, 24 V, 220 V, CC ou CA). Por isso ligar na tensão "errada" não gera falha; num componente real, use a tensão da bobina comprada.

**Estados**

- `energized` (boolean, calculado pela engine) — Bobina energizada

> KM1, KM2 etc. identificam contatores independentes. Os contatos principais e auxiliares deste dispositivo acompanham a mesma bobina.

**Consumo declarado:** ~125 mA na bobina (`currentMa`). Entra no orçamento de corrente (docs/COMPONENT-SDK.md): passar do limite gera a falha `overload` (só aviso, nada desliga).

_Origem: protótipo v0.5, tipo `contact3`. Modelo lógico/didático; em equipamentos reais a identificação dos bornes varia por fabricante._
