# Relé temporizador 24 Vcc — retardo na desenergização (TOF)

Relé temporizador de trilho DIN com bobina 24 Vcc e um contato reversível. O contato comuta na hora em que A1-A2 energiza e só volta ao repouso depois do tempo ajustado com a bobina desenergizada.

**Uso:** ventilação/exaustão que continua depois de desligar a máquina, pós-lubrificação, manter um freio liberado por alguns segundos, iluminação temporizada de escada.

| Borne | Função | Comportamento |
|---|---|---|
| A1 | Bobina (+) | +24 V comuta o contato na hora; ao cair, inicia a contagem. |
| A2 | Bobina (−) | Retorno 0 V (M). |
| 15 | Comum | Contato seco, isolado da bobina. |
| 16 | Normalmente fechado | Abre ao energizar; fecha o tempo depois da desenergização. |
| 18 | Normalmente aberto | Fecha ao energizar; abre o tempo depois da desenergização. |

**Estados**

- `energized` (boolean, calculado) — bobina energizada
- `output` (boolean, calculado) — contato comutado
- `delay` (number, slider 0,5–60 s) — tempo ajustado, por instância
- `elapsed` (number, calculado) — tempo decorrido em ms desde a desenergização

**Diagrama de tempo**

```
A1-A2   ___|‾‾‾‾‾‾‾‾|_____________
15-18   ___|‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾‾|_____
                    |<- t ->|
```

Reenergizar durante a contagem cancela o desligamento.

_Modelo lógico/didático: muitos TOF reais precisam de alimentação permanente em A1-A2 e de um borne de comando separado (B1); aqui a própria bobina é o comando, como nos temporizadores "sem alimentação auxiliar". O tempo é o tempo virtual da simulação. A identificação dos bornes varia por fabricante._
