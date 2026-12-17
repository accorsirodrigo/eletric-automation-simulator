# Módulo de expansão 2 AQ 4–20 mA

Módulo de 2 saídas analógicas 4–20 mA. O programa escreve o valor em mA (ex.: AQ0 := 7.5;).

**Uso:** Comandar referência de velocidade de inversor, válvula proporcional ou indicador de painel 4–20 mA.

**Acoplamento:** no Inspector, escolha a CPU em *Acoplado a* e a posição (slot). O módulo é alimentado e comandado pelo barramento da CPU: o LED acende quando a CPU está alimentada. CPUs compatíveis declaram `expansion` no manifesto (o CLP genérico aceita até 8 módulos).

**Endereçamento contínuo:** os pontos continuam a numeração da CPU na ordem dos slots. Ex.: CPU com I0–I3 + este módulo no slot 1 → o primeiro ponto vira I4. O Inspector mostra o endereço global de cada borne.

| Borne | Função | Comportamento |
|---|---|---|
| AQ0 | Saída analógica AQ0 | Sinal 4–20 mA imposto pelo programa; limitado à faixa, 0 com a CPU fora de RUN. |
| AQ1 | Saída analógica AQ1 | Sinal 4–20 mA imposto pelo programa; limitado à faixa, 0 com a CPU fora de RUN. |
| M | Comum analógico | Referência das saídas; ligue ao COM do equipamento comandado. |

**Estados**

- `powered` (boolean, calculado) — Barramento OK

_Modelo lógico/didático; em equipamentos reais a identificação dos bornes e o endereçamento variam por fabricante._
