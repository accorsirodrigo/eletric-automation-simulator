# Indicador analógico 0–10 V

Indicador de painel para sinal 0–10 V. Mostra o valor recebido em SIG/COM; '—' sem sinal válido.

**Uso:** Ver o valor de uma saída analógica AQ (ou de um simulador de sinal) sem precisar de outro CLP.

| Bornes | Função | Comportamento |
|---|---|---|
| SIG | Sinal | Entrada 0–10 V; ligue numa saída analógica. |
| COM | Comum | Referência do sinal; ligue ao comum (M) da saída analógica. |

**Estados**

- `value` (number, calculado) — Leitura em V; NaN (mostrado como "—") sem sinal ou com mais de uma fonte no mesmo fio.

_Modelo lógico/didático; em equipamentos reais a identificação dos bornes e o endereçamento variam por fabricante._
