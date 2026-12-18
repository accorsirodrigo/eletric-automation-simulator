# Fonte 5 Vcc

Fonte de 5 Vcc para lógica e módulos de interface (ex.: USB, regulador 7805).

**Uso:** Alimentar módulos relé de 5 V, optoacopladores e drivers do lado da lógica de 5 V, separada do comando de 24 V.

| Borne | Função | Comportamento |
|---|---|---|
| 5V | Positivo | Potencial fixo +5 V durante a simulação. |
| GND | Referência | 0 V. Pode ser unido ao M da fonte de 24 V (referência comum); o +5 V nunca pode encostar no +24 V (curto). |

> 5 V e 24 V são potenciais diferentes: ligar o +5 V no +24 V é curto-circuito. Unir os 0 V (GND com M) é permitido e é o que se faz quando os circuitos compartilham referência. Para isolar de verdade, use um optoacoplador.

**Capacidade declarada:** 500 mA (`maxCurrentMa`, típico de USB). Entra no orçamento de corrente (docs/COMPONENT-SDK.md): passar do limite gera a falha `overload` (só aviso, nada desliga).

_Modelo lógico/didático: a simulação não calcula corrente. Tensão de acionamento (`ratedVoltage`) e consumo/capacidade declarados (`currentMa`/`maxCurrentMa`, falha `overload`) são verificados como regras; o valor real depende do fabricante. Em módulos reais a identificação dos bornes varia por fabricante._
