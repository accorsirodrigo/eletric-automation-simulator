# Relé de interface reversível (bobina 5 a 220 V)

Relé de interface slim para trilho DIN, bobina universal (5 a 220 V) e um contato reversível seco. Usado para dar saída a relé a CLPs com saída transistor.

**Uso:** "DO a relé" para o CLP ou módulos DO8 (saída transistor): a saída Q aciona A1 e o contato seco 11/14 chaveia outra tensão (ex.: 220 Vac de uma fonte monofásica, ou outro circuito de 24 V).

| Borne | Função | Comportamento |
|---|---|---|
| A1 | Entrada da bobina | Fase ou + energiza; ligue numa saída Q do CLP ou num contato de comando. |
| A2 | Retorno da bobina | Retorno (neutro ou 0 V). |
| 11 | Comum | Contato seco, isolado da bobina. |
| 12 | Normalmente fechado | Ligado ao 11 em repouso; abre quando a bobina energiza. |
| 14 | Normalmente aberto | Fecha com o 11 quando a bobina energiza. |

> **Bobina universal:** aciona com qualquer tensão da bancada (5 V, 24 V, 220 V, CC ou CA). Por isso ligar na tensão "errada" não gera falha; num componente real, use a tensão da bobina comprada.

**Estados**

- `energized` (boolean, calculado pela engine) — Bobina energizada

**Consumo declarado:** ~17 mA na bobina (`currentMa`). Entra no orçamento de corrente (docs/COMPONENT-SDK.md): passar do limite gera a falha `overload` (só aviso, nada desliga).

_Modelo lógico/didático: a simulação não calcula corrente. Consumo/capacidade declarados (`currentMa`/`maxCurrentMa`, falha `overload`) são verificados como regras; o valor real depende do fabricante. Em módulos reais a identificação dos bornes varia por fabricante._
