# Tanque simulado com válvula proporcional 4–20 mA

Tanque de 0–100 % com válvula de entrada proporcional comandada por 4–20 mA, consumo de saída ajustável, chaves de nível baixo/alto e transmissor de nível 4–20 mA. Feito para malhas PID de nível.

**Uso:** Malha fechada de nível com PID: LT → AI do CLP → SCALE → PID → AQ 4–20 mA → Y. Mude o consumo durante a simulação para ver a malha corrigir.

| Bornes | Função | Comportamento |
|---|---|---|
| Y | Comando da válvula de entrada | Sinal 4–20 mA (4 = fechada, 20 = 100 % aberta); ligue numa saída AQ de corrente. |
| M | Comum | Referência do comando Y e do transmissor LT; ligue ao M do CLP/módulo. |
| C | Comum das chaves de nível | Ligue ao +24 V; LSL e LSH devolvem este potencial quando atuadas. |
| LSL | Chave de nível baixo | Fecha com C quando o nível fica ≤ 10 % (abre acima de 12 %). |
| LSH | Chave de nível alto | Fecha com C quando o nível chega a ≥ 90 % (abre abaixo de 88 %). |
| LT | Transmissor de nível | Sinal 4–20 mA proporcional a 0–100 %; ligue numa entrada AI de corrente (COM em M). |

**Estados**

- `level` (number, calculado) — Nível (%).
- `valve` (number, calculado) — Comando da válvula (mA).
- `consumption` (number, ajustável) — Consumo.
- `low` (boolean, calculado) — Nível baixo (LSL).
- `high` (boolean, calculado) — Nível alto (LSH).
- `overflow` (boolean, calculado) — Transbordando.
- `empty` (boolean, calculado) — Vazio.

**Dinâmica (integrador):** nível' = 5 %/s × abertura − 3 %/s × consumo/100 %, com abertura = (Y − 4 mA)/16 mA (sem sinal válido = fechada). Com consumo em 50 % (−1,5 %/s) a válvula precisa de 30 % de abertura (8,8 mA) para manter o nível.

_Modelo lógico/didático: o processo é integrado no tempo virtual da simulação (subpassos fixos de 50 ms) e não calcula vazão real nem potência; em equipamentos reais a identificação dos bornes varia por fabricante._
