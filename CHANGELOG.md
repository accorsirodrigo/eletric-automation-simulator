# Changelog

## Não publicado

### Exemplo: bomba da caixa em três modos

- `water-tank-level-relay-220vac` 1.1.0: contato **MAX1/MAX2** (NF de nível máximo).
- Exemplo `bomba-caixa-220v-3-modos`: comando 220 V com emergência, liga/desliga e seletora manual / semiautomático / automático.

### Compartilhar por link

- Botão **Compartilhar**: copia um link com o projeto inteiro comprimido no fragmento `#p=` (sem servidor). Abrir o link carrega o projeto e o guarda na lista deste navegador.

### Bobina universal

- Relés auxiliares (`relay-24vdc-1no1nc`, `relay-24vdc-2no2nc`, `interface-relay-24vdc-1co`) e contatores (`contactor-2p-24vdc`, `contactor-3p-24vdc`) 1.2.0: a bobina aciona com qualquer tensão (sem `ratedVoltage`); os ids não mudaram.

### Bomba d'água e caixa (220 Vca)

- **Componentes:** `power-supply-220vac` (rede monofásica L/N), `submersible-pump-1cv-220vac` (consumo em slider), `water-tank-level-relay-220vac` (caixa com boia eletrônica: saída NA/NF, liga em ≤ 30 % e desliga acima de 90 %, nível em slider) e `overload-relay-adjustable` (relé de sobrecarga com ajuste de corrente e tempo de disparo).
- **Engine (ADR 0012):** `load.currentState` (consumo ajustável), behavior `current-sensor` (corrente dos polos), `flow-source`/`flow-sink` (o "cano" entre bomba e caixa é um fio), `process.adjustable` (slider na própria variável) e `threshold` `over` (estritamente acima).

### Arduino Uno (F7.1)

- **Pacote `@quadrolab/mcu`:** ATmega328P emulado com avr8js (MIT) em tempo virtual — portas B/C/D, timers 0/1/2 (PWM), ADC de 10 bits, USART. Intel HEX validado (registros, checksum, ≤ 32 KB). Spike: `npx tsx scripts/bench-mcu.ts` (~11× tempo real em Node num PC).
- **Behavior `mcu`** (core, schema, registry) e `firmware` por instância no projeto. **ADR 0011:** firmware como dado em emulador isolado (exceção registrada no princípio 2 do AGENTS.md).
- **Engine:** fatias de E/S de 1 ms no `advance()`; saída HIGH une o pino ao 5V, LOW ao GND (24 V num pino em saída = curto); entrada com pull-up interno; ADC lê fonte analógica de tensão; PWM conta como ligado e publica o duty; falhas `input-overvoltage` (pino e ADC), `floating-input`, `firmware` e `overload` por pino (20 mA, fornecendo ou drenando); RESET e perda de alimentação reiniciam o firmware. API: `mcuStatus`, `mcuSerialTake`, `mcuSerialWrite`, `setFirmware`.
- **Componentes:** `arduino-uno`, `led-5v-red` (LED com resistor, 15 mA, polarizado) e `relay-module-5v-1ch-low` (módulo relé ativo em nível baixo, pendência da F7.0).
- **Interface:** botão **Firmware · Serial** na face e no painel: carregar `.hex` (erro com número da linha), remover, monitor serial com envio, pinos em uso; face mostra firmware, execução e duty dos pinos em PWM.
- **Componente `relay-module-5v-1ch-transistor`:** módulo relé ativo em nível alto com transistor (5 mA no IN), para ligar direto num pino do Arduino sem aviso de sobrecarga; o `relay-module-5v-1ch` (70 mA no IN) continua no exemplo de orçamento de corrente.
- **Firmware `.bin` e `.elf`:** além do `.hex`, o Arduino aceita a imagem crua (`.bin`, exige a tabela de vetores AVR) e o ELF do avr-gcc (`.elf`, só arquitetura AVR); tudo vira Intel HEX ao carregar, então o formato do projeto não muda (`firmwareToHex` em `@quadrolab/mcu`).
- **Esquema:** a referência cruzada segue o `timer` até a bobina — no relé temporizador, a bobina (A1-A2) lista o contato 15-18 e o contato aponta para a bobina (antes ficavam sem referência).
- **Relé pisca-pisca:** modo `cycle` no behavior `timer` (ligado pelo preset, desligado pelo preset, começando ligado) e componente `timer-relay-24vdc-flasher` (meio período 0,2–10 s).
- **`control.text`** (opcional, schema): texto do botão na face; o RESET do `arduino-uno` (1.0.1) mostra "RESET" em vez de "Pressionar".
- **Sketches de exemplo** (`.ino`) em `packages/mcu/fixtures/`; os `.hex` ainda não estão no repositório.
- **Processo:** `TRACKING.md` (plano, decisões, próximo passo) para qualquer agente assumir no meio; `GEMINI.md`/`CLAUDE.md` apontam para ele e para o AGENTS.md.

### Regras elétricas na engine (F7.0)

- **Sobretensão em entrada** (`inputVoltage` em `plc-runtime`/`plc-expansion`): + de fonte acima da tensão nominal da entrada, referenciada ao M do CLP, gera a falha `input-overvoltage` e a entrada lê 0. CLP genérico (1.3.0) e módulos DI8/DI16 declaram 24 V.
- **Polaridade** (`load.polarized`): LED/opto só liga com + no 1º borne; invertido não liga e gera `reverse-polarity`. Optoacopladores 24→5 V e 5→24 V atualizados.
- **Orçamento de corrente declarativo:** `currentMa` nas cargas, `maxCurrentMa` nas fontes e `outputMaxCurrentMa` nas saídas digitais de CLP/módulos geram a falha `overload` (só aviso, nada desliga). A corrente real continua não calculada — ver [ADR 0007](docs/adr/0007-orcamento-de-corrente-declarativo.md).
- **Valores declarados** nos manifestos (versões incrementadas): fonte 5 V 500 mA, fonte 24 V 5 A, saída de CLP/DO8 500 mA, módulo relé 5 V 70 mA, sinaleiros 20 mA, relés 17–36 mA, contatores 100–125 mA, LED de opto 10 mA, entrada do ULN2003 1 mA.
- **Exemplo** `orcamento-corrente`: fonte 5 V com módulos relé e saída Q0 com contatores; chaves que passam do limite e mostram a falha.
- **Docs:** regras elétricas em `docs/COMPONENT-SDK.md`, `docs/PLC.md`, fichas dos componentes, README e ROADMAP (F7.0 entregue, exceto relé ativo em nível baixo, que vai com a F7.1).

### Projetos em IndexedDB e PWA offline (F2.1)

- **Lista de projetos** (botão **Projetos**): vários projetos salvos neste navegador em IndexedDB, com data de alteração, abrir, renomear, duplicar e excluir (com confirmação). Sem o limite de ~5 MB do localStorage e sem travar a UI ao salvar.
- **Migração automática** do autosave antigo (`quadrolab:project:v1`) na primeira abertura; a chave antiga fica como cópia de segurança.
- Exemplos e **Novo** só entram na lista quando alterados; **Abrir** (arquivo) salva na hora. Trocar de projeto zera o desfazer.
- **Fallback** para localStorage quando o IndexedDB não está disponível (ex.: alguns modos privados); `?storage=localstorage` força o fallback.
- Janelas da IHM (`#hmi`) e do editor do CLP (`#plc=<tag>`) recebem o projeto ao vivo pelo BroadcastChannel e, sem a principal aberta, leem o projeto atual do armazenamento.
- **PWA offline:** manifest com ícones, service worker gerado no build (sem dependências novas) com pré-cache do app inteiro; funciona sem internet depois da primeira visita, na raiz e no subcaminho do GitHub Pages. Aviso **Nova versão disponível — Recarregar** e botão **⤓ Instalar** quando o navegador oferece.
- Testes do repositório de projetos (memória e localStorage, migração, cota estourada) em `apps/web/test`. ADR 0008.

### Temporizadores e relé térmico por tempo (F3)

- **Behavior `timer`** na engine, em tempo virtual: modos `on-delay` (TON), `off-delay` (TOF) e `pulse` (TP); condição = E de estados boolean; tempo fixo (`presetMs`) ou ajustável por instância (`presetState` + `presetUnit`); tempo decorrido em `elapsed`; `latch` para disparo com rearme manual. Vencimentos são eventos no instante exato de `advance`, então vários passos pequenos dão o mesmo resultado que um grande. ADR 0009.
- **Componentes novos:** relé temporizador 24 Vcc com retardo na energização (`timer-relay-24vdc-on-delay`) e na desenergização (`timer-relay-24vdc-off-delay`), bornes A1/A2 e contato 15-16/18, ajuste de 0,5 a 60 s.
- **Relé térmico 1.2.0:** "Sobrecarga simulada" + "Tempo de disparo" (1–60 s). Desarma sozinho após o tempo, fica desarmado até o rearme (desligar o TRIP). O TRIP manual continua igual e projetos antigos não mudam (sobrecarga desligada por padrão). A simulação não calcula corrente: a sobrecarga é um comando do usuário (ver ficha).
- **Bancada:** a face de qualquer componente com `timer` mostra decorrido/ajuste e uma barra de progresso; a altura da face cresce com os controles.
- **Exemplo** `partida-temporizada-termico`: partida direta com sinaleiro "motor em regime" após 5 s (TON) e sinaleiro de falha térmica (97-98).
- **Skill `novo-componente`:** agora cria temporizadores TON/TOF e componentes com disparo por tempo; `teste-rapido.ts` aceita passos `"advance": ms`.

### Esquema elétrico: DXF, folha do CLP e várias folhas (F5.3)

- **Folhas A3** (mm) com moldura, colunas numeradas e carimbo (projeto, data, autor, revisão, **folha n/N**). O circuito quebra em folhas de 14 colunas sem partir o motor.
- **Referências cruzadas `folha.coluna`** (`/2.3`): bobina ↔ contatos casados pelo estado que comanda cada contato (funciona com drivers de vários canais, como o ULN2003); redes que continuam em outra folha terminam com `→ 3.1` / `2.14 ←`; pontos de I/O apontam para a folha do CLP.
- **Folha de I/O do CLP**: rack (CPU + módulos por slot, faixas de endereço) e régua de entradas e saídas com endereço global, módulo:borne, o que está ligado, descrição, faixa analógica e referência ao circuito; pontos livres como "reserva".
- **Botão DXF**: AutoCAD 2000 (AC1015), unidades em mm, camadas (MOLDURA, BARRAMENTOS, FIOS, SIMBOLOS, TEXTOS, REFERENCIAS, TABELAS), folhas lado a lado; gerado sem biblioteca a partir do mesmo desenho do SVG.
- **Esquema** baixa um SVG por folha; **PDF** imprime todas as folhas (uma por página A3).
- Listas de materiais e de fios em folha própria, continuando com cabeçalho repetido.
- Correções: elementos com um polo solto (canal livre de driver, contato reserva) não aparecem mais pendurados; barramentos de fontes diferentes no mesmo nível (24 V e 5 V) não se sobrepõem.
- API do core: `buildSchematicModel` (agora paginado, com `sheets`, `plcs`, `lists`), `buildSchematicDrawing`, `generateSchematicSheetsSvg`, `generateSchematicDxf`, `encodeDxf`; `generateSchematicSvg` continua (todas as folhas num só SVG).

### Bancada: fios ortogonais, multi-seleção e copiar/colar (F2.1)

- **Fios ortogonais:** segmentos horizontais/verticais estilo diagrama de painel. O fio sai do borne na direção natural e a rota automática evita atravessar os componentes. Botão ∿/⌐ na placa alterna a preferência global (guardada no navegador); cada fio pode forçar curvo ou ortogonal no painel.
- **Ajuste da rota:** com um fio ortogonal selecionado, arraste as alças dos trechos. Os pontos de dobra ficam no projeto (`wire.points`, opcional) e acompanham quando o grupo é movido; "Refazer rota automática" volta ao automático.
- **Multi-seleção:** Shift+arrastar no fundo marca uma área; Ctrl/Shift+clique soma ou remove; Ctrl+A seleciona tudo; Esc limpa. No celular, o botão ⬚ liga o modo seleção (arrastar marca a área, tocar soma/remove). Arrastar um dos selecionados move o grupo; Delete exclui todos.
- **Copiar/colar/duplicar:** Ctrl+C, Ctrl+V, Ctrl+D ou botões no painel. Leva os fios entre os componentes copiados, gera tags novas pelo prefixo (K1 → próximo K livre), desloca a cópia e preserva programa do CLP, estados iniciais, cores e rótulos. Módulo de expansão copiado com a CPU acopla na cópia; sozinho, acopla na mesma CPU se houver vaga.
- **Formato do projeto:** `Wire.route` (`curve` | `ortho`) e `Wire.points` opcionais, validados em `validateProject`; `formatVersion` continua 1.0 (projetos antigos abrem iguais).
- Lógica pura em `packages/core` (`wire-route.ts`, `board-edit.ts`) com testes.

### Processos simulados e REAL em memória (F6)

- **Behaviors novos na engine** (genéricos, por manifesto): `process` (integrador ou 1ª ordem, integrado em subpassos fixos de 50 ms do tempo virtual, determinístico com `advance` fracionado), `analog-transmitter` (estado number → 0–10 V / 4–20 mA) e `threshold` (estado number → boolean com histerese; limiar fixo ou ajustável). Ver ADR 0010.
- **Componentes novos** (categoria Processos): `process-tank-pump-24vdc` (bomba e válvula de saída 24 Vcc, consumo ajustável), `process-tank-valve-4-20ma` (válvula de entrada proporcional 4–20 mA) e `process-oven-24vdc` (resistência por SSR 24 Vcc ou 0–10 V, termostato reversível ajustável). Todos com chaves/transmissor e face genérica com barra, limiares e estados.
- **CLP: memórias REAL `MD0..MD15`** (`memoryReals` no manifesto) em ST e Ladder (MOVE, matemática, LIMIT, SCALE, comparação, operandos e saída do PID), no monitor do Inspector e no Modbus como float32 em holding registers 100–131 (40101–40132), leitura/escrita. `plc-generic-4di4do` 1.3.0. Programas existentes não mudam.
- Valor inicial do processo (nível, temperatura) pode ser definido por instância (`"states": { "level": 30 }`).
- **Exemplos** `processo-tanque-pid-nivel` (Ladder, PID de nível com SP/Kp/Ti em MD) e `processo-forno-pid` (ST, PID 0–10 V ou liga/desliga com histerese).
- Registry passa a verificar sobreposição também das áreas Modbus de contadores, PID e MD.

### Eletrônica de interface 5 V ↔ 24 V (F7.0, só manifestos)

- **Componentes novos:**
  - fonte 5 Vcc;
  - módulo relé 5 V (1 canal, ativo em nível alto);
  - relé de interface 24 Vcc slim (1 reversível), o "DO a relé" para saídas transistor do CLP;
  - optoacopladores 24→5 V e 5→24 V;
  - driver ULN2003 (7 canais, coletor aberto).
- **Exemplo** `eletronica-interface-5v-24v`: botão de 5 V → opto → entrada do CLP; Q0 → relé de interface → sinaleiro; chave de 5 V → ULN2003 → sinaleiro de 24 V; chave de 5 V → módulo relé → sinaleiro de 24 V.
- **Roadmap:** F7 dividida em F7.0 (eletrônica de interface; faltam as regras de sobretensão em entrada, polaridade e orçamento de corrente) e F7.1 (Arduino com avr8js e .hex do usuário), com os pré-requisitos da avaliação.

### Manutenção

- `.gitattributes` força LF nos arquivos gerados (`packages/core/src/generated/**`, `schemas/*.json`). Corrige o falso "validador gerado desatualizado" do `npm run check` no Windows com `core.autocrlf=true`.

### Componentes

- `relay-24vdc-2no2nc`: relé auxiliar 24 Vcc com 2 contatos NA (13/14, 43/44) e 2 NF (21/22, 31/32), bobina A1/A2 com `ratedVoltage: 24`.

### Skill para criar componentes

- `.claude/skills/novo-componente`: skill do Claude Code que entrevista o usuário (descrição, aplicação e tensão primeiro; depois bornes, acionamento e indicação) e cria `manifest.json` + `docs.md` de componentes físicos só com behaviors existentes. Recusa CLP, relé programável, Arduino, temporizadores e o que exigir código novo.
- `receitas.md` com composições testadas: sinaleiro CC/CA, botões, chaves, seletora, relé/contator, sensor PNP, fim de curso, fontes CC e monofásica, borne, motor e transmissor.
- `scripts/teste-rapido.ts`: monta um mini-quadro a partir de um cenário JSON e confere estados e falhas.

### Menu de componentes recolhível

- **Seções:** cada seção recolhe ou expande ao clicar no título, que mostra a quantidade de itens. Há também o atalho "Recolher todas / Expandir todas". Durante uma busca, as seções com resultado ficam abertas.
- **Menu inteiro:** o botão « recolhe o menu para uma faixa estreita, liberando espaço para a bancada. Clicar na faixa reabre. No celular o menu continua sendo uma gaveta.
- O estado fica salvo neste navegador.

### Editor do CLP: tamanho e janela própria

- **A− / A+:** ajustam o tamanho do texto do ST e do desenho do Ladder.
- **⤢ Maximizar:** o editor ocupa a tela inteira. O zoom e o modo maximizado ficam salvos neste navegador.
- **⧉ Nova janela:** abre o editor numa janela própria (`#plc=<tag>`), levando o rascunho. Ali ele recebe a memória ao vivo e aplica o programa na simulação da janela principal, com confirmação e aviso se a principal não responder.
- O canal entre janelas (`BroadcastChannel`) foi para `apps/web/src/sync.ts`, compartilhado com a IHM.

### Blocos Ladder: TP, contadores, bordas, matemática, SCALE e PID

- **Temporizadores:** TP (pulso) além de TON/TOF; PT por constante ou word (`"presetMs": "MW3"`, `PT := MW3`); `T0.ET` legível em comparações, MOVE e blocos.
- **Contadores** C0..C7 (`counters` no manifesto): CTU, CTD e CTUD com contagem por borda, R/LD, PV por constante ou MW, `C0.CV` legível; no ST `C0(CU := .., R := .., PV := ..)`, `.Q/.QU/.QD/.CV`.
- **Bordas:** contatos P/N no Ladder; `R_TRIG`/`F_TRIG` no ST.
- **Matemática e conversão** com EN: ADD, SUB, MUL, DIV (divisão por zero não escreve), LIMIT e SCALE (ex.: 4–20 mA → 0–100 %, limitado por padrão), gravando em MW ou AQ. No ST: `MIN`, `MAX`, `LIMIT`, `ABS`, `SCALE`.
- **PID** (PID0..PID1, `pidLoops`): SP/PV/ganhos por constante ou endereço, saída AQ/MW com limites, Ti/Td em s, amostragem em tempo virtual, anti-windup, manual sem degrau, ação direta/reversa; no ST `PID0(..., OUT => AQ0)` e `PID0.OUT`.
- **Editor Ladder** redesenhado: rede desenhada com trilho, contatos e bloco; toque abre o painel de propriedades (sem hover); paleta de blocos por grupo; erros na própria rede; monitoração ao vivo (contatos que conduzem, ET, CV, estado do PID). Monitor do CLP mostra contadores e malhas PID.
- **Modbus:** CV dos contadores em IR 400.. (INT16) e SP/PV/saída dos PID em IR 500.. (float32).
- CLP genérico 1.2.0; exemplo `clp-ladder-pid-nivel`; ADR 0006. *Converter Ladder → ST* cobre todos os blocos (agora em `@quadrolab/plc`).

### Celular

- Botão **CLP** na barra inferior abre o programa direto (com vários CLPs, uma lista para escolher). Antes o botão "Programa" ficava só na face do CLP, que no celular costuma ficar fora da tela.
- O enquadramento no celular começa no primeiro componente, e não na borda vazia da placa.
- A barra do topo rola dentro da tela em vez de alargar a página. Antes, o navegador reduzia o layout e os modais (como o editor do CLP) abriam deslocados.

### Esquema elétrico

- **Esquema elétrico:** os pontos de I/O dos módulos de expansão passam a mostrar o endereço do programa (numeração contínua: borne I0 do DI8 no slot 1 = **I4**), com o borne físico ao lado. Antes aparecia o endereço local do manifesto, que se confundia com as entradas da CPU.

### Bridge Modbus

- `--allow-origin` documentado na ajuda e em docs/MODBUS.md, para usar a interface publicada (GitHub Pages) com o bridge local. Aceita a URL completa, que é normalizada para a origem, e recusa valores inválidos.
- O bridge informa no terminal cada página recusada, com o comando para liberá-la. A interface (painel Modbus e IHM) mostra o comando com a sua própria origem quando não está em `localhost`.

## Não lançado — Exportar esquema elétrico (F5.3)

- **Esquema elétrico em SVG** gerado do quadro montado (generateSchematicSvg em @quadrolab/core), com botões **Esquema** (SVG) e **PDF** (impressão A3) na barra:
  - circuitos de **potência** e **comando** separados automaticamente, em trilhas verticais entre os barramentos;
  - representação desmembrada (bobina e contatos em lugares diferentes) com referência cruzada olha.coluna;
  - lista de materiais, lista de fios e carimbo.
- Manifestos ganham o campo opcional schematic (dica de símbolo); lâmpadas, botões, seletoras, disjuntores e relé térmico foram anotados (versão 1.1.0).
- Ficam para depois: DXF, folha do programa do CLP/mapa Modbus, múltiplas folhas.

## 1.0.0-alpha.6 — Módulos de expansão

- **Módulos de expansão do CLP** acoplados à CPU (`expansionOf`, `slot`), com endereçamento contínuo por área:
  - DI8, DI16 e DO8 (transistor);
  - AI4 0–10 V e AI4 4–20 mA;
  - AQ2 0–10 V e AQ2 4–20 mA.
  - O CLP genérico aceita até 8 módulos.
- **Saídas analógicas AQ:**
  - ST (`AQ0 := expr;`) e MOVE no Ladder;
  - limitadas à faixa do módulo; 0 fora de RUN;
  - no Modbus, float32 a partir do IR 300.
- **Indicador analógico** 0–10 V e 4–20 mA (`analog-meter`).
- **Interface:**
  - módulo da biblioteca acopla sozinho na CPU com vaga;
  - Inspector com *Acoplado a*, *Slot* e endereços globais;
  - bornes do módulo mostram o endereço global;
  - monitor do CLP mostra AQ.
- **IHM:** o gerador de telas cria a tela "E/S" quando há mais pontos do que cabem na Operação.
- Exemplo `clp-modulos-expansao` e ADR 0005.

## 1.0.0-alpha.5 — IHM

- **IHM em janela separada** (`#hmi`, botão ▤ IHM). A comunicação com o CLP é só por Modbus TCP, via bridge. O mesmo bridge também fala com equipamento real em host:porta.
- **Pacote `@quadrolab/hmi`:**
  - codificação de tags (bool, int16, uint16, float32, uint32, escala);
  - planejador de leituras agrupadas;
  - gerador de telas a partir do mapa Modbus.
- **Editor visual de telas:**
  - 8 tipos de elemento;
  - arrastar e redimensionar com grade;
  - propriedades com notação Modbus e o nome do ponto no mapa;
  - várias telas e configuração de comunicação.
- **Bridge:**
  - papel `hmi` (cliente Modbus TCP com pool de conexões);
  - novo `ModbusTcpClient`.
- **Projeto:** campo `hmi` (telas e conexão), sincronizado entre as janelas.
- **Roadmap:** F5.3 (exportar esquema elétrico) e F5.4 (I/O configurável e módulos de expansão) entram na fila.

## 1.0.0-alpha.4 — 2026-12-17
- CLP: words INT16 `MW0..MW15` (ST numérico, Ladder `move` e `compare` entre valores, escrita externa em M/MW).
- Modbus: mapa padrão declarado no manifesto do CLP (I→DI, Q→coils ro, M→coils 100+, MW→holding, AI bruto 0–27648 e float32, T.ET uint32), Unit ID por CLP, ordem de words ABCD/CDAB, exceções 0x0A/0x0B.
- Bridge local (`npm run bridge`): Modbus TCP ⇄ WebSocket ⇄ interface web, por imagem de endereços; aceita só origens locais.
- Interface: botão/painel Modbus com status, clientes conectados, tabela de endereços por Unit (com notação 1-based) e ordem das words; monitor mostra as words MW.
- CLI: `modbus run <projeto>` (headless) e `modbus bridge`; validador do manifesto gerado em etapa própria (`gen:validator`).

## 1.0.0-alpha.3 — 2026-12-17
- `apps/web`: interface web (Vite + React + TS) com engine em Web Worker e tempo real × velocidade (0,1–5×).
- Bancada SVG desenhada só a partir dos manifestos: arrastar, ligar bornes (toque/clique), fios coloridos por potencial (+, 0 V, L1/L2/L3), botões momentâneos, chaves, seletoras, sliders, indicadores, motor com sentido de giro, destaque de falhas.
- Biblioteca com busca, ficha ⓘ (docs.md), inspetor (tag, descrição, estados iniciais/ao vivo, cor de fio), placa e trilhos DIN.
- CLP na UI: LEDs de I/O e analógicas, RUN/STOP, editor de programa (Structured Text com numeração de linhas e erros ao vivo; Ladder em formulário; conversão Ladder→ST), troca de programa online, monitor de memória e temporizadores.
- Projetos: exemplos, novo, abrir (1.0 ou v0.5 automático), exportar, autosave, desfazer/refazer.
- Mobile: gavetas inferiores, pan com um dedo, pinça para zoom.

## 1.0.0-alpha.2 — 2026-12-17
- Novo pacote `@quadrolab/plc`: IR comum, compilador Ladder, compilador Structured Text (subconjunto IEC 61131-3 com IF/ELSIF, TON/TOF, aritmética, `VALID`), runtime de varredura determinístico.
- Engine: tempo virtual (`advance`), behaviors `plc-runtime` e `analog-source`, `setProgram`, `plcMemory`; STOP mantém memória, perda de alimentação zera.
- Componentes: CLP genérico 4DI/4DO/2AI, simuladores 0–10 V e 4–20 mA (validade NAMUR 3,6–21 mA). Os 23 tipos do protótipo estão migrados.
- Importador v0.5 converte o programa Ladder do CLP.
- Exemplos `clp-ladder-partida-analogico` e `clp-st-partida-alarme`; validador compila os programas dos exemplos.

## 1.0.0-alpha.1 — 2026-12-17
- Migração de 20 tipos do protótipo 0.5 para manifestos (disjuntores 1–4P, disjuntor motor, relé térmico, emergência, seletora I-0-II, chave mantida, contatores 2P/3P, fonte trifásica, motor, distribuidor...), com fichas ⓘ geradas das descrições originais.
- Sinaleiros vermelho e amarelo como variantes puramente declarativas.
- Engine: `three-phase-source`, `three-phase-load` (sentido de giro), `contact.activeWhen` para seletoras, controle `selector`, curto por classe de potencial, estados iniciais por instância.
- Importador de projetos v0.5 (`importPrototypeV05`, `npm run import:v05`) e exemplo `partida-direta-trifasica` com mapa Modbus.

## 1.0.0-alpha.0 — 2026-12-17
- Monorepo (npm workspaces) com `@quadrolab/core`, `@quadrolab/engine`, `@quadrolab/modbus`.
- Manifesto de componente v1 (JSON Schema + validação semântica) e registry com carga em runtime.
- Engine lógica: selo, curto-circuito, oscilação, compatibilidade de tensão, potenciais por borne.
- Componentes: fonte 24 Vcc, borne passante, botões NA/NF, relé 24 Vcc 1NA+1NF, sinaleiro verde.
- Servidor Modbus TCP (FC 01–06, 15, 16) + CLI headless; exemplo de partida com retenção.

## 0.1–0.5 (protótipo HTML, ChatGPT)
Bancada 2.5D, 23 componentes, CLP com Ladder, analógicos, mobile, fichas ⓘ, placa configurável.
