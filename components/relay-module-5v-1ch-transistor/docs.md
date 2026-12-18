# Módulo relé 5 V (1 canal, com transistor)

Módulo relé de 1 canal **ativo em nível alto**, com transistor na entrada: o pino de comando só fornece a
corrente de base (~5 mA) e a bobina é alimentada pelo VCC. É o jeito certo de ligar um relé direto num
pino de Arduino (limite de 20 mA por pino).

| Borne | Função |
|---|---|
| VCC | +5 V do módulo (bobina) — só físico na simulação |
| GND | 0 V da lógica de 5 V |
| IN | comando: **+5 V aciona** (`digitalWrite(pino, HIGH)`); consome ~5 mA |
| COM / NO / NC | contato seco reversível |

- Diferença para o `relay-module-5v-1ch`: aquele declara os 70 mA da bobina no IN (útil para o exemplo de
  orçamento da fonte 5 V), e ligado direto num pino do Arduino dá aviso de sobrecarga.
- Simplificação: o consumo da bobina pelo VCC não entra no orçamento de corrente.
- Ativo em nível baixo (opto na entrada): use `relay-module-5v-1ch-low`.
