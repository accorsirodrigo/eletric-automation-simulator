# Optoacoplador 5 V → 24 V

Isolador óptico: o LED de entrada (5 V entre A e K) liga o fototransistor de saída, que conduz entre C e E. Entrada e saída ficam galvanicamente isoladas.

**Uso:** Comandar uma entrada de CLP 24 V (ou um relé de interface) a partir de uma saída de 5 V, mantendo os circuitos isolados.

| Borne | Função | Comportamento |
|---|---|---|
| A | Anodo da entrada | +5 V em relação ao K acende o LED interno. Outra tensão gera falha. |
| K | Catodo da entrada | Referência (0 V) do lado da entrada. |
| C | Coletor da saída | Lado de 24 V: ligue +24 V em C e E numa entrada do CLP (ou numa bobina de relé de interface). |
| E | Emissor da saída | Conduz com C enquanto a entrada está ativa. |

**Estados**

- `active` (boolean, calculado pela engine) — Entrada ativa

> Na simulação a saída é uma **chave** entre C e E (sem queda de tensão, sem resistor de pull-up). Para levar um nível a uma entrada, ligue o + da tensão de saída em C e a entrada em E. A polaridade da entrada não é verificada: inverter A e K também acende (limitação da simulação lógica).

_Modelo lógico/didático: a simulação não calcula corrente. Os limites reais (ex.: ~20 mA por pino de microcontrolador) não são verificados; a tensão de acionamento sim (`ratedVoltage`). Em módulos reais a identificação dos bornes varia por fabricante._
