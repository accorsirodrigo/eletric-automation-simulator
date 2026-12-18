# ADR 0010 — Processos simulados e memórias REAL (MD)

## Contexto
Para treinar malhas fechadas (nível, temperatura) a bancada precisava de um processo físico que respondesse ao comando do CLP. Até a F5.5 a "malha" era fechada ligando a AQ direto na AI ou ajustando um simulador de sinal à mão. Também faltava REAL em memória: ganhos e setpoints com decimais exigiam escalar por 10/100 numa MW INT16. Restrições: engine e UI não conhecem tipos de componente; engine determinística em tempo virtual (`advance(ms)`).

## Decisão
- **Três primitivos genéricos, compostos no manifesto** (nada de "tanque" na engine):
  - `process`: variável de processo num estado number calculado. Modelo `integrator` (dx/dt = Σ ganho·f, ex.: nível) ou `first-order` (τ·dx/dt = base + Σ ganho·f − x, ex.: temperatura com perda para o ambiente). Cada entrada lê um estado do **próprio componente**: boolean (bomba ligada = 1), number escalado min..max (válvula proporcional lida por `analog-meter`, válvula manual em slider; NaN = 0) ou constante (sem `state`). Limitado a `min..max`.
  - `analog-transmitter`: estado number → sinal 0–10 V / 4–20 mA em [SIG, COM], linear e limitado à faixa de saída (vira driver analógico como `analog-source`/AQ).
  - `threshold`: estado number → estado boolean com histerese (`above`/`below`, limiar constante ou estado ajustável). Combinado com `contact`, vira chave de nível, termostato, pressostato.
  Comando elétrico (bomba, SSR) reaproveita `load`; comando analógico reaproveita `analog-meter`.
- **Integração numérica**: subpasso fixo `PROCESS_STEP_MS = 50` numa **grade absoluta** de tempo virtual (50, 100, 150 ms…), agendado no mesmo laço das varreduras do CLP. Assim `advance(1000)` e mil `advance(1)` dão resultados idênticos. Entradas constantes por partes durante o subpasso; integrador por Euler (exato para entrada constante) e 1ª ordem pela solução exata `x ← alvo + (x − alvo)·e^(−h/τ)`, incondicionalmente estável (sem oscilação numérica para qualquer τ). No mesmo instante, o processo anda antes da varredura (a física antecede a leitura).
- **Estado publicado arredondado a 0,001**, com o valor interno em precisão total: só há `solve()` e eventos quando o valor visível muda — o forno em regime não resolve o circuito a cada subpasso por variações de 10⁻⁹.
- **Histerese obrigatória na prática** dos limiares dos componentes (chaves de nível ±2 %, termostato 5 °C): evita chaveamento a cada subpasso perto do limiar.
- **Condição inicial por instância**: o projeto pode definir o valor inicial do estado de um `process` (exceção explícita à regra "estado calculado não tem valor inicial").
- **MD (REAL)**: área `MD0..MDn-1` (`memoryReals` no manifesto, opcional), guardada como float32 (`Math.fround`, satura em ±3,4e38) para que o valor interno seja igual ao lido via Modbus. Nova expressão `real`, destino `real` e `Stmt assignReal` na IR; mesmas regras de "expressão inválida não escreve". Modbus: área opcional `modbus.reals` (HR float32 rw, 2 registradores por MD; no CLP genérico a partir do HR 100, após MW0–15). Escrita de float em FC16 junta as duas metades; FC06 numa metade combina com a outra; NaN/infinito é recusado.

## Alternativas descartadas
- Behavior específico `tank`/`oven`: violaria a regra de tipos e não serviria para pressão, vazão etc.
- Integrar a cada `advance(ms)` com dt variável: resultado dependeria de como a UI fatia o tempo (não determinístico entre UI e testes).
- Euler explícito na 1ª ordem: instável/oscilante se alguém declarar τ menor que o passo.
- MD como double: o valor lido via Modbus (float32) divergiria do usado pelo programa.

## Consequências
- Transmissores simulados não exigem alimentação do laço (mesma simplificação de `analog-source`). Vazão de saída não depende do nível (sem √h); o modelo é didático.
- Processos com alta dinâmica (τ < 0,5 s) ficam pouco resolvidos com passo de 50 ms; o passo é constante da engine, não do manifesto.
- O CLP genérico passa a 1.3.0 (`memoryReals: 16`, `modbus.reals: 100`). Manifestos de terceiros sem MD continuam válidos.
