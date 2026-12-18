# Módulo relé 5 V (1 canal)

Módulo relé de 1 canal com bobina de 5 V acionada pela entrada IN (ativo em nível alto) e contato reversível seco.

**Uso:** Ponte entre uma lógica de 5 V (microcontrolador, sensor 5 V) e cargas do quadro: o contato seco COM/NO/NC pode chavear 24 Vcc ou uma bobina de contator. É o jeito de comandar o quadro a partir de 5 V sem misturar as tensões.

| Borne | Função | Comportamento |
|---|---|---|
| VCC | Alimentação do módulo | +5 V. Só referência física: na simulação a bobina é acionada por IN. |
| GND | Referência | 0 V da lógica de 5 V. |
| IN | Entrada de comando | +5 V em IN (em relação ao GND) energiza o relé (ativo em nível alto). Tensão diferente de 5 V gera falha. |
| COM | Comum do contato | Contato seco, isolado da lógica de 5 V. |
| NO | Normalmente aberto | Fecha com COM quando o relé energiza. |
| NC | Normalmente fechado | Ligado ao COM em repouso; abre quando o relé energiza. |

**Estados**

- `energized` (boolean, calculado pela engine) — Relé acionado

> Simplificações: só o modelo **ativo em nível alto** (IN em +5 V aciona); módulos ativos em nível baixo exigiriam modelar o pino em 0 V puxando corrente. O borne VCC é apenas físico. A falha de tensão aparece se IN receber 24 V.

**Consumo declarado:** ~70 mA com o relé ligado (`currentMa`), contado na fonte/saída que leva o + ao IN (no real a bobina puxa do VCC e o IN só alguns mA). Entra no orçamento de corrente (docs/COMPONENT-SDK.md): passar do limite gera a falha `overload` (só aviso, nada desliga).

_Modelo lógico/didático: a simulação não calcula corrente. Tensão de acionamento (`ratedVoltage`) e consumo/capacidade declarados (`currentMa`/`maxCurrentMa`, falha `overload`) são verificados como regras; o valor real depende do fabricante. Em módulos reais a identificação dos bornes varia por fabricante._
