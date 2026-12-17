# Indicador analógico 4–20 mA

Indicador de painel para sinal 4–20 mA. Mostra o valor recebido em SIG/COM; '—' sem sinal válido.

**Uso:** Ver o valor de uma saída analógica AQ (ou de um simulador de sinal) sem precisar de outro CLP.

| Bornes | Função | Comportamento |
|---|---|---|
| SIG | Sinal | Entrada 4–20 mA; ligue numa saída analógica. |
| COM | Comum | Referência do sinal; ligue ao comum (M) da saída analógica. |

**Estados**

- `value` (number, calculado) — Leitura em mA; NaN (mostrado como "—") sem sinal, com corrente fora de 3,6–21 mA ou com mais de uma fonte no mesmo fio.

_Modelo lógico/didático; em equipamentos reais a identificação dos bornes e o endereçamento variam por fabricante._
