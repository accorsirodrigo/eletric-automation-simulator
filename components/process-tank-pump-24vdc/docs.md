# Tanque simulado com bomba e válvula de saída 24 Vcc

Tanque de 0–100 % com bomba de enchimento e válvula solenoide de saída (24 Vcc), consumo ajustável, chaves de nível baixo/alto e transmissor de nível 4–20 mA.

**Uso:** Controle de nível liga/desliga: a bomba (P) enche, a válvula (V) e o consumo esvaziam; LSL/LSH vão a entradas digitais do CLP e LT a uma AI 4–20 mA.

| Bornes | Função | Comportamento |
|---|---|---|
| P | Bomba de enchimento | Liga com +24 V em P e 0 V em M (contator/saída Q do CLP). |
| V | Válvula solenoide de saída | Abre com +24 V em V e 0 V em M; esvazia o tanque. |
| M | Comum 0 V | Retorno da bomba e da válvula e referência (COM) do transmissor LT. |
| C | Comum das chaves de nível | Ligue ao +24 V; LSL e LSH devolvem este potencial quando atuadas. |
| LSL | Chave de nível baixo | Fecha com C quando o nível fica ≤ 10 % (abre acima de 12 %). |
| LSH | Chave de nível alto | Fecha com C quando o nível chega a ≥ 90 % (abre abaixo de 88 %). |
| LT | Transmissor de nível | Sinal 4–20 mA proporcional a 0–100 %; ligue numa entrada AI de corrente (COM em M). |

**Estados**

- `level` (number, calculado) — Nível (%).
- `pump` (boolean, calculado) — Bomba ligada.
- `drain` (boolean, calculado) — Válvula de saída aberta.
- `consumption` (number, ajustável) — Consumo.
- `low` (boolean, calculado) — Nível baixo (LSL).
- `high` (boolean, calculado) — Nível alto (LSH).
- `overflow` (boolean, calculado) — Transbordando.
- `empty` (boolean, calculado) — Vazio.

**Dinâmica (integrador):** nível' = 4 %/s × bomba − 3 %/s × válvula − 1 %/s × consumo/100 %. O nível fica limitado a 0–100 %; em 100 % com a bomba ligada o estado `overflow` (transbordando) acende, em 0 % o `empty` (vazio).

_Modelo lógico/didático: o processo é integrado no tempo virtual da simulação (subpassos fixos de 50 ms) e não calcula vazão real nem potência; em equipamentos reais a identificação dos bornes varia por fabricante._
