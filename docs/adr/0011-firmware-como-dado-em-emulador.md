# ADR 0011 — Firmware como dado em emulador isolado (Arduino Uno, F7.1)

**Status:** aceito · 2026-12-18

## Contexto
A F7.1 traz um Arduino Uno para a bancada. Um microcontrolador só faz sentido rodando o programa do usuário, e o princípio 2 do AGENTS.md diz: "nunca executar código vindo de manifesto, projeto ou arquivo importado". O projeto também é local-first e determinístico (princípios 3 e 5): nada de servidor de compilação, nada de relógio real dentro da engine.

## Decisão
- **O firmware é dado, não código do host.** O usuário traz o binário compilado (Intel HEX, gerado na Arduino IDE em *Sketch → Exportar binário compilado* ou pelo `arduino-cli`). O QuadroLab nunca compila C/C++ nem avalia JavaScript vindo do usuário: o HEX é carregado na memória de programa de um **emulador do ATmega328P** (avr8js, MIT), que interpreta instruções AVR.
- **Isolamento:** o programa emulado só enxerga o que o emulador expõe — flash, SRAM, EEPROM e periféricos (portas B/C/D, timers, ADC, USART). Não há caminho do AVR para o DOM, rede, arquivos ou APIs do navegador. A ligação com o resto da simulação é só pelos pinos (níveis lógicos, tensão no ADC) e pela serial (bytes), lidos e escritos pela engine.
- **Validação na entrada:** o Intel HEX é conferido (formato dos registros, checksum de cada linha, tipos de registro suportados, endereços dentro de 32 KB de flash). HEX inválido é recusado com mensagem; nunca é "consertado".
- **Orçamento de ciclos:** a CPU roda em fatias de tempo virtual (16 MHz → 16 000 ciclos por ms simulado). A engine só executa os ciclos do tempo pedido em `advance(ms)`; um firmware em laço infinito não trava a página porque quem decide quanto tempo simular é o host (o worker da UI limita a fração de tempo real).
- **Determinismo:** as entradas dos pinos são amostradas no início de cada fatia de E/S (quantum fixo); as saídas são lidas ao fim dela. O mesmo HEX com as mesmas entradas gera os mesmos eventos, sem `Date.now()` nem `performance.now()` dentro da engine.
- **Persistência:** o HEX fica no projeto, por instância do componente (`ComponentInstance.firmware`), como texto. Exportar o projeto leva o firmware junto.
- **Modelo elétrico lógico,** coerente com o resto da engine: saída HIGH liga o pino ao 5V da placa, saída LOW ao GND; entrada lê o potencial da rede; pull-up interno; ADC lê fontes analógicas de tensão; PWM entra como valor médio (duty). Detalhes em `docs/COMPONENT-SDK.md` (behavior `mcu`).

## Alternativas descartadas
- **Compilar `.ino` no navegador** (clang/avr-gcc em WebAssembly): dezenas de MB, compilação lenta em celular e um toolchain inteiro para manter. Pode virar recurso opcional no futuro, sempre produzindo HEX.
- **Serviço de compilação na nuvem:** fere o local-first e o "sem serviços pagos/sem backend obrigatório".
- **Simular o "sketch" em JavaScript** (traduzir `digitalWrite` etc.): seria executar código do usuário no host e não reproduz o que um Arduino real faz (timers, interrupções, tempo de instrução).
- **Emulador próprio:** o avr8js já é usado em produção (Wokwi), é MIT, puro TypeScript e sem dependências.

## Consequências
- O princípio 2 do AGENTS.md ganha a exceção explícita: "firmware de microcontrolador roda só dentro do emulador isolado (este ADR)".
- O usuário precisa da Arduino IDE (ou arduino-cli) para gerar o HEX. Os firmwares de exemplo vêm prontos no repositório (`packages/mcu/fixtures/*.hex`, com o `.ino` ao lado e script de build).
- Desempenho vira requisito: meta de pelo menos 0,5× o tempo real num celular de entrada, medida no spike (A2 do TRACKING.md).
- Fora do escopo inicial: bibliotecas de periféricos (LCD, I²C, SPI, sensores), EEPROM persistente entre sessões, outros microcontroladores (ESP32, RP2040), Modbus RTU pela serial.
