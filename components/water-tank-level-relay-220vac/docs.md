# Caixa d'água com boia eletrônica 220 Vca

Caixa d'água simulada com boia eletrônica alimentada em 220 Vca e saída a relé NA/NF.

**Uso:** sensor de nível para comandar a bomba. O relé liga com o nível **≤ 30 %** e só desliga quando passa de **90 %** (histerese). Ao iniciar entre os dois, fica em repouso.

| Bornes | Função | Comportamento |
|---|---|---|
| L | Fase | Alimentação 220 V da boia. |
| N | Neutro | Alimentação da boia. |
| AGUA | Entrada de água | Ligue ao recalque da bomba; a caixa enche enquanto há vazão. |
| C | Comum do relé | Contato seco. |
| NA | Contato NA | Fecha com C quando precisa encher; abre quando a caixa enche. |
| NF | Contato NF | Fechado com C em repouso (caixa cheia ou boia sem alimentação). |
| MAX1 / MAX2 | Nível máximo (NF) | Contato seco fechado enquanto a caixa não está cheia; abre em 90 % ou mais, mesmo sem alimentação. Use para desligar sozinho uma partida manual. |

**Estados**

- `level` (slider 0–100 %) — nível da caixa; arraste para testar. A bomba soma 3 %/s e o consumo tira até 2 %/s.
- `consumption` (slider) — consumo de água.
- `powered`, `inflow`, `need`, `full`, `relay` (calculados).

Sem 220 V em L/N o relé não atua: C–NA aberto e C–NF fechado.

> Modelo lógico/didático: não calcula vazão real e não transborda para fora de 100 %.
