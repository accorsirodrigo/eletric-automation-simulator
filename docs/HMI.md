# IHM (módulo `@quadrolab/hmi` + janela `#hmi`)

A IHM abre numa **janela separada** e fala com o CLP **só por Modbus TCP**, como uma IHM real. Ela não lê a memória do simulador diretamente. Assim, as mesmas telas servem para o CLP simulado e para um equipamento real na rede.

```
Janela principal (simulação) ──WS──┐
                                   ├── bridge (npm run bridge) ── Modbus TCP :5020 ── CLP simulado
Janela IHM (#hmi) ─────────WS──────┘                          └─ Modbus TCP host:porta ── equipamento real
```

## Uso
1. `npm run bridge` (porta Modbus 5020; WS em ws://127.0.0.1:5021).
2. No QuadroLab: **Modbus → Conectar** e **▶ Simular**.
3. Clique em **▤ IHM**. A janela abre em `…/#hmi`. Se o navegador bloquear o pop-up, abra esse endereço manualmente na mesma origem.
4. Na primeira vez, use **Gerar telas a partir do mapa Modbus**. Isso cria as telas *Operação* e *Diagnóstico* do CLP.
5. Para ajustar, use **✎ Editar telas**:
   - **Mover e redimensionar:** arraste o elemento ou puxe o canto (grade de 8 px). **Delete** exclui o elemento.
   - **Adicionar:** botão (pulso), chave, sinaleiro, display, setpoint, barra, texto e alarme.
   - **Endereço:** cada elemento aponta para tabela/endereço (base 0), tipo (`bool`, `int16`, `uint16`, `float32`, `uint32`), Unit ID opcional e escala bruto→engenharia. O painel mostra a notação 0x/1x/3x/4x e o nome do ponto no mapa do projeto.
   - **Telas:** criar, renomear e excluir telas.
   - **Comunicação:** host/porta (vazio = CLP simulado do bridge), Unit ID, ciclo de leitura e ordem das words.

As telas ficam salvas no próprio projeto (`project.hmi`). Elas são exportadas junto com o JSON e sincronizadas entre as janelas (BroadcastChannel).

## Comportamento
- **Leitura:** a IHM agrupa os tags em poucas requisições por tabela/unit (FC 1/2/3/4), a cada `pollMs` (padrão 200 ms).
- **Escrita:** coil usa FC 5; registradores usam FC 6, ou FC 16 para 32 bits. O botão (pulso) escreve 1 ao pressionar e 0 ao soltar.
- **Erros de comunicação:**
  - Uma exceção (ex.: 0x0B com a simulação parada) aparece como `####` no elemento, com a descrição no *tooltip* e numa faixa vermelha.
  - Sem bridge, o indicador mostra "sem bridge" e a IHM reconecta sozinha.
- **Alarme:** fica ativo quando o tag booleano está em 1, ou quando o valor numérico ≥ `threshold`. O gerador usa 32767 (falha de sinal analógico).

## Limites atuais
- Uma conexão Modbus por IHM (um host/porta). Tags podem trocar de Unit ID.
- Sem receitas, histórico/tendência, usuários e senhas. Esses ficam para fases seguintes.
- O artifact publicado no claude.ai não alcança o bridge local (CSP). Use `npm run dev` ou `npm run preview` na sua máquina.
