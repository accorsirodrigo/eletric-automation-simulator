# TRACKING — trabalho em andamento

> **Arquivo de controle para qualquer agente (Claude, Gemini, Codex) ou pessoa que assumir.**
> Leia isto inteiro antes de mexer no código. Atualize ao fim de cada passo: marque o que
> terminou, anote decisões e escreva o **próximo passo** concreto. Se o trabalho parar no
> meio (tokens, erro), quem chegar depois continua a partir da seção "Próximo passo".

## Frente atual: F7.1 — Arduino Uno (emulação AVR)

- **Branch:** `feat/f7-1-arduino` → **mergeada na `main`** (PR #22, merge `ccd7bec`, deploy ok em 2026-12-18).
  Continuação (exemplos/pendências): branch `feat/f7-1-exemplos`.
- **Pedido do usuário (Accorsi), 2026-12-18:** começar o Arduino; código feito no PC dele
  (`E:\private\web-eletric-sim`), não mais só na nuvem; manter este tracking; pode abrir branch,
  fazer push, merge, rebase da main etc.
- **Referências:** `docs/ROADMAP.md` (seção F7, pré-requisitos da F7.1), `AGENTS.md` (regras),
  `docs/COMPONENT-SDK.md` (behaviors), `docs/adr/0003` (tempo virtual) e `0007` (orçamento de corrente).

### Plano (marque [x] ao concluir; mantenha a ordem)

- [x] **A0.1** Branch `feat/f7-1-arduino`, este arquivo, ponteiros `GEMINI.md`/`CLAUDE.md`.
- [x] **A0.2** ADR 0011 "Firmware como dado em emulador isolado" (princípio 2 do AGENTS.md,
      limite 32 KB, validação Intel HEX, orçamento de ciclos, determinismo) + nota no AGENTS.md.
- [ ] **A1** ⚠️ BLOQUEADO (ver Pendências) — Fixtures de firmware: `.ino` + `.hex` versionados em `packages/mcu/fixtures/`
      (blink, botão com pull-up → LED, analogRead → PWM, eco serial, saída ativa em nível baixo).
      Script de build `packages/mcu/fixtures/build.sh` (avr-gcc + ArduinoCore-avr baixados do GitHub;
      ver "Ambiente"). Os `.hex` ficam commitados: só precisa do toolchain quem mudar um `.ino`.
- [x] **A2** Pacote `@quadrolab/mcu` (dep. `avr8js` MIT): parser/validador Intel HEX; classe do
      ATmega328P (CPU 16 MHz, portas B/C/D, timers 0/1/2, ADC, USART); API de pinos (direção,
      nível, pull-up), `run(ms)`, serial in/out; testes com as fixtures; spike de desempenho
      (meta ≥ 0,5× tempo real em celular de entrada → medir MHz efetivos em Node).
- [x] **A3** Core: behavior `mcu` (tipos + `schema.ts` + validador gerado), campo
      `ComponentInstance.firmware` (`{ format: 'ihex', name, hex }`), componente
      `components/arduino-uno` (manifest + docs.md). Fonte analógica 0–5 V se fizer falta.
- [x] **A4** Engine: MCU no `advance()` (quantum fixo de E/S), modelo elétrico dos pinos
      (ver "Decisões"), ADC, PWM como valor médio, sobretensão, pino flutuante, sobrecarga por
      pino, reset/perda de alimentação; testes de integração (blink→LED, botão pull-up,
      24 V no pino, módulo relé ativo em nível baixo, curto saída×GND).
- [x] **A5** Web: carregar `.hex` por instância (arquivo + firmwares de exemplo), face da placa
      (LED L/D13, TX/RX, alimentação, duty PWM), monitor serial, worker com orçamento de ciclos.
- [~] **A6** (docs ✅; exemplo e medição em celular pendentes — dependem dos `.hex`) Exemplo `examples/arduino-*.project.json`, docs (README, COMPONENT-SDK, ROADMAP,
      CHANGELOG), verificação no navegador e desempenho.
- [x] **A7** PR para `main`, merge, conferir deploy do GitHub Pages. (PR #22)

### Decisões tomadas (com motivo)

1. **avr8js** (MIT, npm `avr8js@0.21.1`) emula o ATmega328P; nada de compilar C no navegador.
2. **Firmware = Intel HEX trazido pelo usuário** (Arduino IDE: *Sketch → Exportar binário compilado*).
   Guardado no projeto como texto, por instância. Validado (checksum, ≤ 32 KB).
3. **Alimentação:** a placa é alimentada pelos bornes `5V`/`GND` (fonte 5 V externa, ex. `power-supply-5vdc`,
   fazendo o papel do USB). VIN/regulador ficam fora da v1.
4. **Modelo elétrico do pino (lógico, como o resto da engine):**
   - saída HIGH → borne unido ao `5V` da placa; saída LOW → unido ao `GND` (fonte e dreno).
     Assim 24 V num pino em saída vira curto-circuito pelo solver já existente.
   - entrada: 1 com o + de fonte CC cujo − está no GND da placa; + de fonte > 5 V → falha
     `input-overvoltage` e lê 0; com pull-up (DDR=0, PORT=1) e rede sem potencial → 1;
     sem pull-up e rede sem potencial → 0 (aviso de pino flutuante só se o borne tiver fio).
   - ADC (A0–A5): tensão de fonte analógica (sinal `voltage`) ou 5 V/0 V digital → 0..1023.
   - PWM: com várias bordas na janela de medição, o pino conta como HIGH eletricamente e a
     placa publica o duty (0–100 %) para a UI.
   - corrente: limite por pino (20 mA recomendado) usando o orçamento de corrente da F7.0.
5. **Tempo:** a CPU roda em fatias de tempo virtual (quantum de E/S fixo); entradas amostradas no
   início de cada fatia. Determinístico, sem relógio real (regra 3 do AGENTS.md).

### Próximo passo

Nada em andamento. A F7.1 está na `main` e publicada. Quando o usuário decidir (ver Pendências):
1. **`.hex` dos exemplos:** commitar `packages/mcu/fixtures/<sketch>/<sketch>.hex`; criar
   `examples/arduino-*.project.json` com o `firmware` embutido; lista de "firmwares de exemplo" no
   `McuDialog` (importar os `.hex` com `?raw` no Vite); testes da engine com os sketches reais.
3. **Desempenho em celular:** abrir um projeto com Arduino num celular de entrada e ver o "simulando · X s"
   acompanhar o relógio (meta ≥ 0,5×).
4. **Compilar `.ino` (decisão do usuário: avaliar depois):** via bridge local (`npm run bridge`) com `arduino-cli`
   instalado no PC do usuário, devolvendo o `.hex` — opcional, local-first; exige ADR (o bridge rodaria um
   compilador). Alternativas descartadas por ora: avr-gcc em WebAssembly (pesado/offline), serviço na nuvem.
5. Ideias anotadas: Modbus/serial e bibliotecas de periféricos ficam fora (ADR 0011).

### Pendências / dúvidas em aberto

- **A1 bloqueado:** baixar e executar o avr-gcc (binário de terceiros) na VM foi barrado pelo auto mode
  do app Claude. Opções: (a) o usuário compila os `.ino` de `packages/mcu/fixtures/` na Arduino IDE
  (*Sketch → Exportar binário compilado*) e salva os `.hex` ao lado; (b) o usuário autoriza rodar o
  toolchain na VM; (c) outro agente com toolchain local gera. **Decisão do usuário (2026-12-18): seguir sem
  os `.hex` por enquanto e pensar depois em como adicionar.** A5/A6 não dependem deles (exemplos ficam para depois).
- **relay-module-5v-1ch declara 70 mA no IN** (ligado direto num pino do Arduino dá aviso de sobrecarga).
  **Resolvido (decisão do usuário, opção 3):** o módulo original ficou como está, porque o exemplo
  `orcamento-corrente` e 3 testes de `electrical-rules.test.ts` dependem dos 70 mA para estourar a fonte 5 V.
  Foi criada a variante `relay-module-5v-1ch-transistor` (ativa em nível alto, 5 mA no IN) para uso com
  Arduino. Limitação conhecida: o consumo da bobina (VCC) não entra no orçamento nas variantes de 5 mA.
- **avr8js não repete conversões no modo contínuo do ADC (ADATE).** O `analogRead()` do Arduino dispara cada
  conversão (ADSC), então funciona; firmware que use free-running fica com a primeira leitura. Anotar nos limites.
- **Montagem da pasta na VM:** um arquivo de teste saiu com conteúdo duplicado depois de regravações
  seguidas. Para regravar um arquivo inteiro: `rm` e depois criar (`cat > arquivo`). Confira com `grep -c`.

### Log (mais recente em cima)

- 2026-12-28 — Claude: compartilhar por link (`apps/web/src/share.ts`, `#p=1.<deflate base64url>`); sem servidor.
- 2026-12-28 — Claude: bobina universal nos relés auxiliares e contatores; `contactor-3p-220vac` removido (pedido do usuário).
- 2026-12-28 — Claude: conjunto bomba d'água 220 Vca (5 componentes, depois 4), behaviors `current-sensor`, `flow-source`,
  `flow-sink`, `load.currentState`, `process.adjustable`, `threshold` `over` (ADR 0012; próximo ADR livre: 0013).
  Teste `packages/engine/test/water-pump.test.ts`. Branch `claude/loving-knuth-qlb8q7`.

- 2026-12-18 — Claude: firmware `.bin` e `.elf` (branch `feat/f7-1-formatos`): `firmwareToHex` em
  `packages/mcu/src/firmware-file.ts` converte para Intel HEX (projeto continua `ihex`); .bin exige tabela de
  vetores AVR; .elf só AVR (e_machine 83), segmentos PT_LOAD com endereço físico < 0x800000. McuDialog aceita
  os três. 3 testes novos.
- 2026-12-18 — Claude: esquema — referência cruzada através do `timer` (`coilStateOf` em
  `packages/core/src/schematic.ts`: contato comandado pela saída de um timer aponta para a bobina do `load`
  em `timer.inputs`). Teste com `partida-temporizada-termico` (falha sem a correção). check: 231 testes.
  Branch `feat/f7-1-exemplos` (RESET rotulado, módulo relé com transistor, pisca-pisca, esta correção)
  **mergeada na `main` pelo PR #23** (`f2a6575`), deploy ok.
- 2026-12-18 — Claude: F3 — `timer` modo `cycle` (pisca-pisca) na engine/schema/tipos/SDK + componente
  `timer-relay-24vdc-flasher` + teste em `timers.test.ts`. ROADMAP: F3 e item 4 da F7.0 marcados.
- 2026-12-18 — Claude: componente `relay-module-5v-1ch-transistor` (variante para Arduino, 5 mA no IN).
- 2026-12-18 — Claude: `control.text` opcional (schema/tipos/Device) para o texto do botão; `arduino-uno` 1.0.1
  com RESET rotulado. Branch `feat/f7-1-exemplos`.
- 2026-12-18 — Claude: PR #22 mergeado (`ccd7bec`), deploy do GitHub Pages ok. O `package-lock.json` precisou
  das dependências de workspace novas (`@quadrolab/mcu` no engine e no web) — sem isso o `npm ci` falha.
- 2026-12-18 — Claude: A5 pronto e docs do A6. Web: protocolo/worker/useSimulation com `firmware`/`serial` e
  `frame.mcu`/`frame.serial`; `components/McuDialog.tsx` (carregar/remover .hex com validação, monitor serial,
  pinos em uso); `McuFace` no Device.tsx (genérico por behavior `mcu`); botão "Firmware · Serial" no Inspector;
  altura da face em geometry.ts. Verificado no Chrome headless (na nuvem do Claude) com um .hex montado pelo
  `asm.ts`: serial "Ola", PWM 25 % no D6 com LED aceso, HEX inválido recusado com a linha, sem erros no console.
  README/CHANGELOG/ROADMAP atualizados. check: 22 arquivos, 229 testes; build ok.
- 2026-12-18 — Claude: A4 pronto. Engine: `McuController`, fatia de E/S de 1 ms (`MCU_IO_QUANTUM_MS`) no laço
  de `advance()` (ordem: processo → temporizador → CLP → MCU), pinos em `buildNets` (HIGH/PWM→5V, LOW→GND),
  leitura de rede com pull-up no próprio chip (pino solto segue o PORT na hora), ADC, PWM (janela de 20 fatias,
  ≥4 bordas), falhas `input-overvoltage`, `floating-input`, `firmware`, `overload` por pino (fornecendo ou
  drenando), curto por pino continua visível durante o reinício. API: `mcuComponents`, `mcuStatus`,
  `mcuSerialTake`, `mcuSerialWrite`, `setFirmware`. Componentes novos: `led-5v-red`, `relay-module-5v-1ch-low`.
  13 testes em `packages/engine/test/mcu.test.ts`. check: 22 arquivos, 229 testes.
- 2026-12-18 — Claude: A3 pronto. `McuBehavior`/`McuPinDef`/`McuFirmware` em types.ts, schema, regras no
  registry, `firmware` validado no projeto, `components/arduino-uno` (manifest + docs), seção no COMPONENT-SDK.
  `scripts/vm-qcheck.sh` = cópia do `~/bin/qcheck` (só para a VM). check: 21 arquivos, 216 testes.
- 2026-12-18 — Claude: A2 pronto. `packages/mcu` (ihex.ts, atmega328p.ts, uno.ts) com 9 testes (HEX, pisca,
  pull-up, serial, ADC, PWM 25 %, reset). Spike: `npx tsx scripts/bench-mcu.ts 3000` → 183 MHz efetivos,
  11,5× tempo real em Node (PC do usuário). `npm run check`: 20 arquivos, 213 testes.
- 2026-12-18 — Claude: ADR 0011 escrito; exceção registrada no princípio 2 do AGENTS.md.
- 2026-12-18 — Claude: branch criada, TRACKING.md, ambiente da VM preparado (ver "Ambiente").

---

## Padrão de trabalho (como o Claude vem trabalhando neste repo)

- **Uma frente por branch**, commits pequenos e descritivos em português. PR para `main` via
  GitHub; merge com o OK do usuário (nesta frente ele já autorizou push/merge).
- Antes de cada commit: `npm run check` (gera validador, typecheck, valida componentes, testes).
  Antes do PR: também `npm run build`. Reportar o que de fato rodou.
- Novo behavior → teste unitário + `schema.ts` + tipos + `docs/COMPONENT-SDK.md` + validador
  regenerado (`npm run gen:validator`).
- Novo recurso visível/comando → README.md e doc específico **no mesmo PR**; CHANGELOG em
  "Não lançado"; ROADMAP marca ✅/⏳.
- ADR numerado em `docs/adr/` para decisão arquitetural (próximo livre: **0013**).
- Não editar `prototype/`. Textos de UI em português, identificadores em inglês.
- Engine headless e determinística: nada de DOM, `node:*` ou relógio real em `packages/engine`.
- Identidade dos commits feitos por agente: `git -c user.name="Claude" -c user.email="noreply@anthropic.com" commit ...`
  (outro agente usa o próprio nome).

## Ambiente (importante para retomar)

- **Repositório local do usuário:** `E:\private\web-eletric-sim` (Windows), remoto
  `https://github.com/accorsirodrigo/eletric-automation-simulator`. Deploy: GitHub Pages
  (workflow na `main`).
- **No Windows** tudo funciona direto: `npm ci`, `npm run check`, `npm run build`, `git push`.
- **Na VM Linux do app Claude** (pasta montada em `~/mnt/web-eletric-sim`):
  - os links de workspace do `node_modules` (junctions do Windows) não são legíveis → os testes
    rodam numa cópia espelho: `rsync ... ~/mnt/web-eletric-sim/ ~/qlab/` (sem `node_modules`/`.git`)
    e `npm ci` em `~/qlab` uma vez; depois `npm run check` lá. Script: `~/bin/qcheck` (cópia versionada em
    `scripts/vm-qcheck.sh`): espelha, roda e **traz de volta o validador e o JSON Schema gerados**.
  - foram adicionados à mão `node_modules/@esbuild/linux-x64` e `@rollup/rollup-linux-x64-gnu`
    (não afetam o Windows).
  - `core.autocrlf=true` no `.git/config` local (o checkout é CRLF; o repositório guarda LF).
  - **git push é bloqueado na VM.** Fluxo usado: commit na VM → `git bundle create` numa pasta
    ignorada → o Claude na nuvem faz `git fetch` do bundle e `git push`. Sem o Claude: rode
    `git push` no Windows mesmo.
