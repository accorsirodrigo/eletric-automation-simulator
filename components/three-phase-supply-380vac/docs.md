# Fonte trifásica 380 Vca

Fonte trifásica ideal para simulação de circuitos de potência.

**Uso:** Alimentar as fases de um motor através de dispositivos de manobra e proteção.

| Bornes | Função | Comportamento |
|---|---|---|
| L1 | Fase 1 | Primeiro potencial de fase virtual. |
| L2 | Fase 2 | Segundo potencial de fase virtual. |
| L3 | Fase 3 | Terceiro potencial de fase virtual. |

> Não há valor de tensão, frequência, corrente ou cálculo de curto-circuito físico.
> Potenciais de fase ideais L1→L2→L3. Ligar duas fases entre si, ou uma fase ao 24 Vcc, gera falha de curto. Tensão/frequência são informativas.

_Origem: protótipo v0.5, tipo `ac`. Modelo lógico/didático; em equipamentos reais a identificação dos bornes varia por fabricante._
