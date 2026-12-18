# Módulo de expansão 8 DO 24 Vcc (transistor)

Módulo de 8 saídas digitais a transistor 24 Vcc tipo fonte (PNP). A alimentação das saídas entra em L+.

**Uso:** Acionar bobinas de contatores, relés e sinaleiros além das saídas da CPU. Ligue L+ no +24 V da fonte e o retorno das cargas no 0 V.

**Acoplamento:** no Inspector, escolha a CPU em *Acoplado a* e a posição (slot). O módulo é alimentado e comandado pelo barramento da CPU: o LED acende quando a CPU está alimentada. CPUs compatíveis declaram `expansion` no manifesto (o CLP genérico aceita até 8 módulos).

**Endereçamento contínuo:** os pontos continuam a numeração da CPU na ordem dos slots. Ex.: CPU com I0–I3 + este módulo no slot 1 → o primeiro ponto vira I4. O Inspector mostra o endereço global de cada borne.

| Borne | Função | Comportamento |
|---|---|---|
| L+ | Alimentação das saídas | +24 V que as saídas fornecem quando ligadas. |
| Q0 | Saída digital Q0 | Fornece o potencial de L+ quando o bit do programa é verdadeiro e a CPU está em RUN. |
| Q1 | Saída digital Q1 | Fornece o potencial de L+ quando o bit do programa é verdadeiro e a CPU está em RUN. |
| Q2 | Saída digital Q2 | Fornece o potencial de L+ quando o bit do programa é verdadeiro e a CPU está em RUN. |
| Q3 | Saída digital Q3 | Fornece o potencial de L+ quando o bit do programa é verdadeiro e a CPU está em RUN. |
| Q4 | Saída digital Q4 | Fornece o potencial de L+ quando o bit do programa é verdadeiro e a CPU está em RUN. |
| Q5 | Saída digital Q5 | Fornece o potencial de L+ quando o bit do programa é verdadeiro e a CPU está em RUN. |
| Q6 | Saída digital Q6 | Fornece o potencial de L+ quando o bit do programa é verdadeiro e a CPU está em RUN. |
| Q7 | Saída digital Q7 | Fornece o potencial de L+ quando o bit do programa é verdadeiro e a CPU está em RUN. |

**Estados**

- `powered` (boolean, calculado) — Barramento OK

**Regras elétricas:** saídas de até 500 mA cada (`outputMaxCurrentMa`). Entra no orçamento de corrente (docs/COMPONENT-SDK.md): passar do limite gera a falha `overload` (só aviso, nada desliga).

_Modelo lógico/didático; em equipamentos reais a identificação dos bornes e o endereçamento variam por fabricante._
