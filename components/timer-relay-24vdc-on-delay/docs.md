# Relé temporizador 24 Vcc — retardo na energização (TON)

Relé temporizador de trilho DIN com bobina 24 Vcc e um contato reversível. Com A1-A2 energizado, conta o tempo ajustado e só então comuta o contato. Ao desenergizar, volta ao repouso na hora e zera a contagem.

**Uso:** partida com retardo (ex.: ligar o segundo motor 5 s depois do primeiro), sinalizar "motor em regime", tempo de transição estrela-triângulo, intertravamento por tempo.

| Borne | Função | Comportamento |
|---|---|---|
| A1 | Bobina (+) | +24 V energiza e inicia a contagem. |
| A2 | Bobina (−) | Retorno 0 V (M). |
| 15 | Comum | Contato seco, isolado da bobina. |
| 16 | Normalmente fechado | Ligado ao 15 em repouso; abre quando o tempo termina. |
| 18 | Normalmente aberto | Fecha com o 15 quando o tempo termina. |

**Estados**

- `energized` (boolean, calculado) — bobina energizada
- `output` (boolean, calculado) — contato comutado (tempo concluído)
- `delay` (number, slider 0,5–60 s) — tempo ajustado, por instância
- `elapsed` (number, calculado) — tempo decorrido em ms, mostrado na face

**Diagrama de tempo**

```
A1-A2   ___|‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾|_____
15-18   ___________|‾‾‾‾‾‾‾‾|_____
           |<- t ->|
```

Se a bobina cair antes do tempo, a contagem é cancelada e recomeça do zero na próxima energização. Mudar o ajuste durante a contagem vale na hora.

_Modelo lógico/didático: o tempo é o tempo virtual da simulação (segue a velocidade 1×/2×/… escolhida). Em equipamentos reais há várias funções (multifunção) e a identificação dos bornes varia por fabricante._
