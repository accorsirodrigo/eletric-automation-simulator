# Fonte 24 Vcc

Fonte virtual de alimentação do circuito de comando em corrente contínua.

**Uso:** Alimentação lógica do CLP, bobinas e lâmpadas de 24 V.

| Bornes | Função | Comportamento |
|---|---|---|
| L+ | Positivo | Potencial fixo +24 V (L+) durante a simulação. |
| M | Retorno / referência | Potencial de referência de 0 V. |

> Fonte ideal. No protótipo v0.5 os bornes se chamavam `+24` e `0V`; aqui seguem a notação usual `L+` / `M`.

**Capacidade declarada:** 5 A (`maxCurrentMa: 5000`, fonte de 120 W). Entra no orçamento de corrente (docs/COMPONENT-SDK.md): passar do limite gera a falha `overload` (só aviso, nada desliga).

_Origem: protótipo v0.5, tipo `dc`. Modelo lógico/didático; em equipamentos reais a identificação dos bornes varia por fabricante._
