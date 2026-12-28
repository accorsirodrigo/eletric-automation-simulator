# Bomba submersa 1 cv 220 Vca

Bomba d'água submersa monofásica de 1 cv, 220 Vca, com consumo de corrente ajustável.

**Uso:** carga da partida de bomba. O slider **Consumo** simula a corrente real, para testar o relé de sobrecarga com ajuste de corrente.

| Bornes | Função | Comportamento |
|---|---|---|
| L | Fase | Alimentação 220 V. |
| N | Neutro | Retorno da alimentação. |
| AGUA | Recalque de água | Ligue à entrada de água da caixa; há vazão enquanto a bomba funciona. |

**Estados**

- `running` (calculado) — em funcionamento.
- `current` (slider 0–20 A) — corrente consumida quando ligada; 7 A é um valor típico aproximado para 1 cv em 220 V.

> Modelo lógico/didático: não simula corrente de partida, fator de potência, capacitor nem funcionamento a seco. Confira a corrente nominal na placa da bomba real.
