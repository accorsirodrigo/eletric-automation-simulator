# Fonte 5 Vcc

Fonte de 5 Vcc para lógica e módulos de interface (ex.: USB, regulador 7805).

**Uso:** Alimentar módulos relé de 5 V, optoacopladores e drivers do lado da lógica de 5 V, separada do comando de 24 V.

| Borne | Função | Comportamento |
|---|---|---|
| 5V | Positivo | Potencial fixo +5 V durante a simulação. |
| GND | Referência | 0 V. Pode ser unido ao M da fonte de 24 V (referência comum); o +5 V nunca pode encostar no +24 V (curto). |

> 5 V e 24 V são potenciais diferentes: ligar o +5 V no +24 V é curto-circuito. Unir os 0 V (GND com M) é permitido e é o que se faz quando os circuitos compartilham referência. Para isolar de verdade, use um optoacoplador.

_Modelo lógico/didático: a simulação não calcula corrente. Os limites reais (ex.: ~20 mA por pino de microcontrolador) não são verificados; a tensão de acionamento sim (`ratedVoltage`). Em módulos reais a identificação dos bornes varia por fabricante._
