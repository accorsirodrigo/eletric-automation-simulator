# Arduino Uno (ATmega328P)

Placa de microcontrolador emulada (F7.1). O QuadroLab roda o **firmware compilado** que você carrega
(Intel HEX), não o código-fonte: o emulador (avr8js) interpreta as instruções AVR em tempo virtual,
isolado do navegador ([ADR 0011](../../docs/adr/0011-firmware-como-dado-em-emulador.md)).

## Como gerar o firmware

Na Arduino IDE, com a placa **Arduino Uno** selecionada: *Sketch → Exportar binário compilado*.
Use o arquivo `<sketch>.ino.hex` (o **sem** `with_bootloader`). Também aceita `.bin` (imagem crua da flash) e `.elf` (saída do avr-gcc/PlatformIO); ambos são convertidos para Intel HEX ao carregar. Exemplos prontos em
`packages/mcu/fixtures/`.

## Bornes

| Borne | Função |
|---|---|
| `5V`, `GND` | alimentação da lógica. Ligue uma **fonte 5 V** (faz o papel do USB). |
| `D0`–`D13` | pinos digitais (D0 = RX, D1 = TX da serial; PWM em D3, D5, D6, D9, D10, D11; LED "L" no D13). |
| `A0`–`A5` | entradas analógicas de 10 bits (0–5 V → 0–1023); também servem como pinos digitais. |

## Modelo elétrico (lógico)

- **Saída HIGH** liga o pino ao `5V` da placa; **saída LOW** liga ao `GND`. Ligar 24 V num pino em saída é curto-circuito.
- **Entrada**: lê 1 com o + de uma fonte de até 5 V cuja referência está no `GND` da placa, e 0 com o `GND`.
  Mais de 5 V gera falha de sobretensão e a entrada lê 0. Sem nada ligado: o **pull-up interno**
  (`INPUT_PULLUP`) lê 1; sem pull-up lê 0 (pino flutuante, com aviso se houver fio).
- **ADC**: lê a tensão de uma fonte analógica de tensão (simulador 0–10 V limitado a 5 V) ou 5 V/0 V de uma rede digital.
- **PWM** (`analogWrite`): o pino conta como ligado e a placa mostra o duty médio.
- **Corrente**: 20 mA por pino (orçamento de corrente declarado pelas cargas). Use transistor, ULN2003,
  optoacoplador ou módulo relé para cargas maiores e para o lado de 24 V.
- **RESET** reinicia o firmware; perder a alimentação também.

## Limites da simulação

Sem bibliotecas de periféricos externos (LCD, I²C, SPI, sensores), sem EEPROM persistente entre sessões,
sem regulador/VIN. A serial aparece no monitor serial do componente.
