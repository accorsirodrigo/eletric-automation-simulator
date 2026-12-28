# Relé de sobrecarga com ajuste de corrente

Relé de proteção de motor que mede a corrente dos polos e desarma quando ela fica acima do ajuste pelo tempo de disparo. Rearme manual.

**Uso:** passe a alimentação do motor pelos polos (numa bomba monofásica, 1-2 e, se quiser, 3-4), ponha o contato 95-96 em série com o comando e o 97-98 no sinaleiro de falha. Ajuste a corrente para a nominal do motor ou um pouco acima.

| Bornes | Função | Comportamento |
|---|---|---|
| 1 | Polo 1 | 1: entrada; 2: saída. Conduz em estado normal. |
| 3 | Polo 2 | 3: entrada; 4: saída. Conduz em estado normal. |
| 5 | Polo 3 | 5: entrada; 6: saída. Conduz em estado normal. |
| 95 | Contato NF | Fechado em estado normal; abre ao disparar. |
| 97 | Contato NA | Aberto em estado normal; fecha ao disparar. |
| 2 | Polo 1 | 1: entrada; 2: saída. Conduz em estado normal. |
| 4 | Polo 2 | 3: entrada; 4: saída. Conduz em estado normal. |
| 6 | Polo 3 | 5: entrada; 6: saída. Conduz em estado normal. |
| 96 | Contato NF | Fechado em estado normal; abre ao disparar. |
| 98 | Contato NA | Aberto em estado normal; fecha ao disparar. |

**Estados**

- `setting` (slider 0,5–25 A) — ajuste de corrente; desarma só **acima** dele.
- `tripDelay` (slider 1–30 s) — tempo acima do ajuste até desarmar.
- `tripped` — desarmado; desligue para rearmar.
- `current`, `overload`, `overloadElapsed` (calculados).

> Modelo lógico/didático: a corrente é o consumo **declarado** das cargas monofásicas depois dos polos. O tempo é fixo (sem curva de disparo nem disparo magnético instantâneo) e o motor trifásico não declara corrente.
