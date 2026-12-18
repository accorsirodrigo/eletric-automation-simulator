# Módulo relé 5 V (1 canal, ativo em nível baixo)

O módulo mais comum com Arduino: optoacoplador na entrada e lógica **invertida**.

| Borne | Função |
|---|---|
| VCC | +5 V do módulo (e do LED do opto da entrada) |
| GND | 0 V da lógica (só físico na simulação) |
| IN | comando: **0 V aciona**; 5 V ou solto desliga |
| COM / NO / NC | contato seco reversível |

- No Arduino: `digitalWrite(pino, LOW)` liga o relé e `HIGH` desliga. Escreva `HIGH` **antes** de
  `pinMode(pino, OUTPUT)` para o relé não acionar na partida (exemplo `rele_ativo_baixo`).
- O pino em LOW drena ~5 mA (LED do opto), declarado como `currentMa`.
- Simplificação: a bobina é modelada como carga entre VCC e IN; o GND é só físico.
