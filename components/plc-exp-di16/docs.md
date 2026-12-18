# Módulo de expansão 16 DI 24 Vcc

Módulo de 16 entradas digitais 24 Vcc (tipo PNP/sink) para o barramento do CLP.

**Uso:** Ampliar as entradas digitais da CPU (botões, fins de curso, contatos auxiliares).

**Acoplamento:** no Inspector, escolha a CPU em *Acoplado a* e a posição (slot). O módulo é alimentado e comandado pelo barramento da CPU: o LED acende quando a CPU está alimentada. CPUs compatíveis declaram `expansion` no manifesto (o CLP genérico aceita até 8 módulos).

**Endereçamento contínuo:** os pontos continuam a numeração da CPU na ordem dos slots. Ex.: CPU com I0–I3 + este módulo no slot 1 → o primeiro ponto vira I4. O Inspector mostra o endereço global de cada borne.

| Borne | Função | Comportamento |
|---|---|---|
| I0 | Entrada digital I0 | Lê 1 com +24 V da fonte cujo 0 V é o M da CPU. |
| I1 | Entrada digital I1 | Lê 1 com +24 V da fonte cujo 0 V é o M da CPU. |
| I2 | Entrada digital I2 | Lê 1 com +24 V da fonte cujo 0 V é o M da CPU. |
| I3 | Entrada digital I3 | Lê 1 com +24 V da fonte cujo 0 V é o M da CPU. |
| I4 | Entrada digital I4 | Lê 1 com +24 V da fonte cujo 0 V é o M da CPU. |
| I5 | Entrada digital I5 | Lê 1 com +24 V da fonte cujo 0 V é o M da CPU. |
| I6 | Entrada digital I6 | Lê 1 com +24 V da fonte cujo 0 V é o M da CPU. |
| I7 | Entrada digital I7 | Lê 1 com +24 V da fonte cujo 0 V é o M da CPU. |
| I8 | Entrada digital I8 | Lê 1 com +24 V da fonte cujo 0 V é o M da CPU. |
| I9 | Entrada digital I9 | Lê 1 com +24 V da fonte cujo 0 V é o M da CPU. |
| I10 | Entrada digital I10 | Lê 1 com +24 V da fonte cujo 0 V é o M da CPU. |
| I11 | Entrada digital I11 | Lê 1 com +24 V da fonte cujo 0 V é o M da CPU. |
| I12 | Entrada digital I12 | Lê 1 com +24 V da fonte cujo 0 V é o M da CPU. |
| I13 | Entrada digital I13 | Lê 1 com +24 V da fonte cujo 0 V é o M da CPU. |
| I14 | Entrada digital I14 | Lê 1 com +24 V da fonte cujo 0 V é o M da CPU. |
| I15 | Entrada digital I15 | Lê 1 com +24 V da fonte cujo 0 V é o M da CPU. |

**Estados**

- `powered` (boolean, calculado) — Barramento OK

**Regras elétricas:** entradas de 24 V (`inputVoltage`): + acima de 24 V gera a falha `input-overvoltage` e a entrada lê 0.

_Modelo lógico/didático; em equipamentos reais a identificação dos bornes e o endereçamento variam por fabricante._
