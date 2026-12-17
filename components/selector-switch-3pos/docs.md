# Chave seletora 3 posições (I-0-II)

Chave seletora de três posições, com um comum e duas vias alternativas.

**Uso:** Simular seleção de modo manual/automático ou duas funções de comando.

| Bornes | Função | Comportamento |
|---|---|---|
| C | Comum | Borne comum que pode se ligar a I ou II. |
| I | Saída posição I | Conectada ao comum apenas na posição I. |
| II | Saída posição II | Conectada ao comum apenas na posição II. |

**Estados**

- `position` (number, selector) — Posição — posições I=1, 0=0, II=2

> Na posição 0 nenhuma das duas vias é ligada.

_Origem: protótipo v0.5, tipo `selector`. Modelo lógico/didático; em equipamentos reais a identificação dos bornes varia por fabricante._
