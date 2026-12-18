# ADR 0007 — Regras elétricas declarativas: sobretensão em entrada, polaridade e orçamento de corrente

## Contexto
A F7 leva a bancada para a eletrônica de interface (5 V ↔ 24 V) e, depois, ao Arduino, cujos pinos têm limites de corrente (~20 mA recomendados por pino no ATmega328P). A engine é **lógica**: redes por union-find com rótulos de potencial, sem resistência nem queda de tensão. Faltavam três erros didáticos comuns: 24 V num pino de 5 V, LED/opto invertido e "pendurar carga demais" numa saída ou fonte. Calcular corrente de verdade exigiria um solver nodal (impedâncias, não linearidade de LEDs/transistores), quebraria a determinismo simples atual e cobraria dados que os manifestos não têm.

## Decisão
- **Continua lógica.** Os limites entram como **dados declarados** no manifesto, todos opcionais (ausente = comportamento anterior; manifestos de terceiros seguem válidos):
  - `load.currentMa` (consumo enquanto energizada), `power-source.maxCurrentMa` (capacidade), `outputMaxCurrentMa` em `plc-runtime`/`plc-expansion` (limite de cada saída digital);
  - `inputVoltage` em `plc-runtime`/`plc-expansion` (tensão nominal das entradas digitais);
  - `load.polarized` (só energiza com o + no 1º borne).
- **Atribuição do orçamento:**
  - fonte → cargas energizadas cujo + e − são dela;
  - saída digital ligada → cargas energizadas cujo borne de + está na rede do borne da saída, com as redes remontadas **sem** as ligações internas saída↔L+ (senão toda carga do L+ cairia na saída). Carga atrás de contatos alimentados pela saída conta; carga no L+ direto não. Duas saídas no mesmo fio somam as mesmas cargas (o modelo não divide corrente).
- **Efeito das violações:**
  - `overload` é **só falha/aviso**: nada é desligado. Desligar (disparo) faria a carga sair do orçamento no passo seguinte e voltar depois — oscilação artificial, dependente de ordem — e não há modelo térmico/tempo de disparo honesto para isso.
  - `input-overvoltage`: a entrada **lê 0** e a falha aparece. Ler 1 premiaria a ligação errada; "queimar" a entrada (estado permanente) exigiria memória de dano fora do projeto. Só contam fontes cujo 0 V está no M do CLP (sem retorno não há corrente), igual à regra que já decide se a entrada lê 1.
  - `reverse-polarity`: a carga não energiza e a falha aparece. Com tensão errada, vale só `voltage-mismatch` (uma falha por ligação).
- **Valores nos manifestos** são aproximados e didáticos (ex.: fonte 5 V 500 mA, saída de CLP 500 mA, módulo relé 5 V 70 mA, sinaleiro 20 mA), documentados nas fichas.

## Consequências
- Engine segue determinística e sem conhecer tipos: as regras leem campos de behaviors. O custo extra é um union-find adicional só quando há saída limitada ligada.
- Fora do modelo (documentado): corrente de entrada do CLP, consumo próprio do CLP/módulos, limite em contatos (`contact`, incluindo canais do ULN2003), inrush e subtensão em entradas. Podem entrar depois como campos opcionais no mesmo estilo.
- Base para a F7.1: o GPIO do Arduino poderá declarar `maxCurrentMa` por pino e total (VCC), reutilizando a mesma atribuição.
- Manifestos atualizados com versão incrementada: fontes 5 V/24 V, cargas 24 V (sinaleiros, relés, contatores), eletrônica de interface, CLP genérico 1.3.0 e módulos DI8/DI16/DO8.
