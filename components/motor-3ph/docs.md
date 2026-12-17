# Motor trifásico

Motor trifásico virtual. Indica funcionamento ao receber três potenciais de fase distintos.

**Uso:** Representar a carga de uma partida direta.

| Bornes | Função | Comportamento |
|---|---|---|
| U | Fase do motor U | Primeira entrada de fase. |
| V | Fase do motor V | Segunda entrada de fase. |
| W | Fase do motor W | Terceira entrada de fase. |

**Estados**

- `running` (boolean, calculado pela engine) — Em funcionamento
- `reverse` (boolean, calculado pela engine) — Sentido reverso

> Indica funcionamento ao receber três fases distintas da mesma fonte e informa o sentido de giro: U-V-W na sequência L1-L2-L3 (ou rotação cíclica) = sentido direto; duas fases invertidas = `reverse`. Não calcula potência, corrente ou partida física.

_Origem: protótipo v0.5, tipo `motor`. Modelo lógico/didático; em equipamentos reais a identificação dos bornes varia por fabricante._
