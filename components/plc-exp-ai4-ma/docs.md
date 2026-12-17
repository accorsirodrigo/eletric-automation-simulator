# Módulo de expansão 4 AI 4–20 mA

Módulo de 4 entradas analógicas 4–20 mA. O programa lê o valor em mA.

**Uso:** Ler mais transmissores 4–20 mA. Corrente fora de 3,6–21 mA é falha de sinal (VALID = FALSE).

**Acoplamento:** no Inspector, escolha a CPU em *Acoplado a* e a posição (slot). O módulo é alimentado e comandado pelo barramento da CPU: o LED acende quando a CPU está alimentada. CPUs compatíveis declaram `expansion` no manifesto (o CLP genérico aceita até 8 módulos).

**Endereçamento contínuo:** os pontos continuam a numeração da CPU na ordem dos slots. Ex.: CPU com I0–I3 + este módulo no slot 1 → o primeiro ponto vira I4. O Inspector mostra o endereço global de cada borne.

| Borne | Função | Comportamento |
|---|---|---|
| AI0 | Entrada analógica AI0 | Sinal 4–20 mA; o comum do transmissor vai no M da CPU. |
| AI1 | Entrada analógica AI1 | Sinal 4–20 mA; o comum do transmissor vai no M da CPU. |
| AI2 | Entrada analógica AI2 | Sinal 4–20 mA; o comum do transmissor vai no M da CPU. |
| AI3 | Entrada analógica AI3 | Sinal 4–20 mA; o comum do transmissor vai no M da CPU. |

**Estados**

- `powered` (boolean, calculado) — Barramento OK

_Modelo lógico/didático; em equipamentos reais a identificação dos bornes e o endereçamento variam por fabricante._
