# Driver ULN2003 (7 canais)

Driver Darlington de 7 canais com saídas em coletor aberto: cada entrada de 5 V liga uma saída que absorve corrente para o GND, acionando cargas de 12/24 V (relés, solenoides, sinaleiros).

**Uso:** Uma saída de 5 V não tem potência para uma bobina de 24 V; o ULN2003 faz a interface: IN1 em +5 V → OUT1 vai ao GND → a bobina ligada entre +24 V e OUT1 energiza. Exige **GND comum** entre a lógica de 5 V e o M de 24 V.

| Borne | Função | Comportamento |
|---|---|---|
| IN1 | Entrada do canal 1 | +5 V em relação ao GND liga o canal. Outra tensão gera falha. |
| IN2 | Entrada do canal 2 | +5 V em relação ao GND liga o canal. Outra tensão gera falha. |
| IN3 | Entrada do canal 3 | +5 V em relação ao GND liga o canal. Outra tensão gera falha. |
| IN4 | Entrada do canal 4 | +5 V em relação ao GND liga o canal. Outra tensão gera falha. |
| IN5 | Entrada do canal 5 | +5 V em relação ao GND liga o canal. Outra tensão gera falha. |
| IN6 | Entrada do canal 6 | +5 V em relação ao GND liga o canal. Outra tensão gera falha. |
| IN7 | Entrada do canal 7 | +5 V em relação ao GND liga o canal. Outra tensão gera falha. |
| GND | Terra comum | 0 V da lógica e retorno das cargas: une o GND do 5 V com o M do 24 V. |
| OUT1 | Saída do canal 1 | Coletor aberto: com o canal ligado, conecta OUT1 ao GND (absorve corrente). A carga vai entre o +24 V e OUT1. |
| OUT2 | Saída do canal 2 | Coletor aberto: com o canal ligado, conecta OUT2 ao GND (absorve corrente). A carga vai entre o +24 V e OUT2. |
| OUT3 | Saída do canal 3 | Coletor aberto: com o canal ligado, conecta OUT3 ao GND (absorve corrente). A carga vai entre o +24 V e OUT3. |
| OUT4 | Saída do canal 4 | Coletor aberto: com o canal ligado, conecta OUT4 ao GND (absorve corrente). A carga vai entre o +24 V e OUT4. |
| OUT5 | Saída do canal 5 | Coletor aberto: com o canal ligado, conecta OUT5 ao GND (absorve corrente). A carga vai entre o +24 V e OUT5. |
| OUT6 | Saída do canal 6 | Coletor aberto: com o canal ligado, conecta OUT6 ao GND (absorve corrente). A carga vai entre o +24 V e OUT6. |
| OUT7 | Saída do canal 7 | Coletor aberto: com o canal ligado, conecta OUT7 ao GND (absorve corrente). A carga vai entre o +24 V e OUT7. |
| COM | Diodos de roda livre | Ligue no + da tensão das cargas (ex.: +24 V) para proteger o driver de cargas indutivas. Só físico na simulação. |

**Estados**

- `ch1` … `ch7` (boolean, calculados pela engine) — canal ligado

> Simplificações: não há limite de corrente por canal de saída (~500 mA no real) nem tensão de saturação; o COM (diodos) é só físico.

**Consumo declarado:** ~1 mA por entrada ligada (`currentMa`). Entra no orçamento de corrente (docs/COMPONENT-SDK.md): passar do limite gera a falha `overload` (só aviso, nada desliga).

_Modelo lógico/didático: a simulação não calcula corrente. Tensão de acionamento (`ratedVoltage`) e consumo/capacidade declarados (`currentMa`/`maxCurrentMa`, falha `overload`) são verificados como regras; o valor real depende do fabricante. Em módulos reais a identificação dos bornes varia por fabricante._
