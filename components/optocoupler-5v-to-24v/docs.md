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

> Na simulação a saída é uma **chave** entre C e E (sem queda de tensão, sem resistor de pull-up). Para levar um nível a uma entrada, ligue o + da tensão de saída em C e a entrada em E.

**Polaridade:** a entrada é um LED (`polarized`): + no A e − no K. Invertida não acende e gera a falha `reverse-polarity`. **Consumo declarado:** ~10 mA no LED (`currentMa`). Entra no orçamento de corrente (docs/COMPONENT-SDK.md): passar do limite gera a falha `overload` (só aviso, nada desliga).

_Modelo lógico/didático: a simulação não calcula corrente. Tensão de acionamento (`ratedVoltage`) e consumo/capacidade declarados (`currentMa`/`maxCurrentMa`, falha `overload`) são verificados como regras; o valor real depende do fabricante. Em módulos reais a identificação dos bornes varia por fabricante._
