# LED vermelho 5 V (com resistor)

LED de 5 mm com resistor de 220 Ω em série, pronto para 5 V (Arduino, fonte 5 V).

| Borne | Função |
|---|---|
| A | anodo (+), via resistor — recebe +5 V ou um pino em HIGH |
| K | catodo (−) — ao 0 V ou a um pino em LOW |

- Acende com o + no **A** e o 0 V no **K**. Invertido não conduz (falha `reverse-polarity`).
- Consumo declarado: **15 mA** (entra no orçamento de corrente; um pino do Arduino aguenta 20 mA).
- Ligado em 24 V gera falha de tensão (no real, queimaria o LED).
