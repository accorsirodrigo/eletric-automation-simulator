# Forno elétrico simulado (resistência 24 Vcc / 0–10 V)

Forno com resistência comandada por SSR 24 Vcc (liga/desliga) ou por sinal 0–10 V (potência proporcional), perda para o ambiente (25 °C), termostato ajustável com contato reversível e transmissor de temperatura 4–20 mA (0–300 °C).

**Uso:** Controle de temperatura liga/desliga (termostato ou CLP com histerese no SSR) ou PID (TT → AI → PID → AQ 0–10 V → Y).

| Bornes | Função | Comportamento |
|---|---|---|
| R | Comando da resistência (SSR) | Com +24 V em R e 0 V em M a resistência liga em potência total. |
| Y | Potência proporcional | Sinal 0–10 V (0 = desligada, 10 V = 100 %) para controlador de potência/tiristor; ligue numa AQ de tensão. |
| M | Comum 0 V | Retorno do comando R e referência (COM) de Y e do transmissor TT. |
| 11 | Comum do termostato | Ligue ao +24 V (ou em série com o comando da resistência). |
| 12 | Termostato NF | Fechado com 11 abaixo do ajuste; abre ao atingir o ajuste (fecha de novo 5 °C abaixo). |
| 14 | Termostato NA | Fecha com 11 ao atingir a temperatura ajustada. |
| TT | Transmissor de temperatura | Sinal 4–20 mA para 0–300 °C; ligue numa entrada AI de corrente (COM em M). |

**Estados**

- `temperature` (number, calculado) — Temperatura (°C).
- `heater` (boolean, calculado) — Resistência ligada (SSR).
- `power` (number, calculado) — Potência comandada (V).
- `setpoint` (number, ajustável) — Ajuste do termostato.
- `hot` (boolean, calculado) — Termostato atuado.

**Dinâmica (1ª ordem):** τ·T' = (25 °C + 300 °C × SSR + 300 °C × Y/10 V) − T, com τ = 60 s. Com a resistência em potência total a temperatura tende a 325 °C (63 % do caminho em 60 s); desligada, esfria até 25 °C. O transmissor satura em 20 mA acima de 300 °C.

_Modelo lógico/didático: o processo é integrado no tempo virtual da simulação (subpassos fixos de 50 ms) e não calcula vazão real nem potência; em equipamentos reais a identificação dos bornes varia por fabricante._
