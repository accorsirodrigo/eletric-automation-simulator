# ADR 0005 — Módulos de expansão do CLP

## Contexto
O CLP genérico tinha I/O fixo no manifesto (4 DI / 4 DO / 2 AI). O usuário precisa de mais pontos e de saídas analógicas, como num CLP modular real.

## Decisão
- **Módulos são componentes** (`plc-expansion`) com endereços *locais*. A instância se acopla a uma CPU com `expansionOf` e `slot`.
- **Endereçamento contínuo por área** na ordem dos slots: I, Q, AI e AQ continuam de onde a CPU parou (CPU I0–I3 + DI8 → I4–I11). Alternativa descartada: endereço por slot (`%I1.0`), mais fiel a alguns fabricantes mas incompatível com o programa, o Modbus e a IHM já existentes.
- `resolvePlcSystems` (core) monta o **behavior efetivo** da CPU. Programa, engine, Modbus, IHM e UI usam só ele; nenhuma dessas camadas conhece módulos diretamente.
- Barramento lógico: o módulo segue a alimentação da CPU. DO usa o L+ do próprio módulo; AQ usa o M do próprio módulo como comum.
- Saídas analógicas (`AQ`) em unidade de engenharia, limitadas à faixa na engine. No Modbus aparecem como float32 a partir do IR 300 (`analogOutFloat`).

## Consequências
- Trocar o slot renumera endereços. O compilador acusa endereços que deixaram de existir, e o Inspector mostra o endereço global de cada borne.
- O limite de módulos vem da CPU (`expansion.maxModules`); a validação do projeto acusa excesso, slot repetido e acoplamento inválido.
- Um módulo solto (sem CPU) é válido e fica inerte, para permitir montar o quadro antes de acoplar.
