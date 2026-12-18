# Firmwares de exemplo (Arduino Uno)

Cada pasta é um sketch da Arduino IDE (o `.ino` tem o nome da pasta). O QuadroLab carrega o
**binário compilado** (Intel HEX), nunca o fonte — ver [ADR 0011](../../../docs/adr/0011-firmware-como-dado-em-emulador.md).

| Sketch | O que faz | Pinos |
|---|---|---|
| `blink` | pisca o LED da placa a cada 500 ms | D13 |
| `botao_pullup` | botão para o GND com pull-up interno acende D13 e liga D7 | D2, D7, D13 |
| `analog_pwm` | A0 (0–5 V) → PWM em D9, valor na serial a 9600 bps | A0, D9, TX |
| `serial_eco` | eco em maiúsculas; "1"/"0" liga/desliga D13 | RX, TX, D13 |
| `rele_ativo_baixo` | módulo relé ativo em nível baixo, alterna a cada 2 s | D8 |

## Gerar os `.hex`

Na Arduino IDE (placa **Arduino Uno**): abra o `.ino` → *Sketch → Exportar binário compilado*.
A IDE cria `build/arduino.avr.uno/<sketch>.ino.hex` dentro da pasta do sketch; copie esse arquivo
para a pasta do sketch como `<sketch>.hex` (use o **sem** `with_bootloader`).

Com `arduino-cli`:

```sh
arduino-cli compile --fqbn arduino:avr:uno --output-dir out packages/mcu/fixtures/blink
cp out/blink.ino.hex packages/mcu/fixtures/blink/blink.hex
```

Os `.hex` ficam versionados: só precisa compilar quem mudar um `.ino`.
