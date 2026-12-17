# Simulador de sinal 4–20 mA

Fonte de sinal de corrente ajustável. Representa um transmissor de processo.

**Uso:** Simular um transmissor para a entrada AI1.

| Bornes | Função | Comportamento |
|---|---|---|
| SIG | Sinal 4–20 mA | Saída analógica virtual ajustável pelo controle deslizante. |
| COM | Comum do sinal | Referência 0 V compartilhada com o CLP virtual. |

**Estados**

- `value` (number, slider) — Sinal

> Não representa a ligação física de um transmissor de dois ou quatro fios nem calcula a malha de corrente.
> O controle vai de 0 a 22 mA para permitir simular falhas: abaixo de 3,6 mA ou acima de 21 mA a entrada do CLP considera o sinal inválido (NAMUR NE43) e `VALID(AI1)` fica falso.

_Origem: protótipo v0.5, tipo `sensorMA`. Modelo lógico/didático; em equipamentos reais a identificação dos bornes varia por fabricante._
