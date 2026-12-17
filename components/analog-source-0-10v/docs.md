# Simulador de sinal 0–10 V

Fonte de sinal de tensão ajustável. Representa um transmissor de processo sem modelar sua eletrônica.

**Uso:** Simular pressão, nível ou temperatura para a entrada AI0.

| Bornes | Função | Comportamento |
|---|---|---|
| SIG | Sinal 0–10 V | Saída analógica de tensão ajustável pelo controle deslizante. |
| COM | Comum do sinal | Referência 0 V compartilhada com o CLP virtual. |

**Estados**

- `value` (number, slider) — Sinal

> Modelo de sinal lógico: não calcula impedância, carga nem alimentação física do sensor.

_Origem: protótipo v0.5, tipo `sensorV`. Modelo lógico/didático; em equipamentos reais a identificação dos bornes varia por fabricante._
