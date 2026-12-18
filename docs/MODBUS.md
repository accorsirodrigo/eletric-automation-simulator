# Modbus TCP

Permite que um software externo (SCADA, IHM, ferramenta de teste ou seu próprio programa) converse com a simulação como se ela fosse um equipamento real.

## Dois modos de uso

| Modo | Comando | Onde roda a simulação | Uso |
|---|---|---|---|
| **Bridge** (com a interface) | `npm run bridge` + `npm run dev` | no navegador | operar o quadro na tela e ver o seu software reagir |
| **Headless** | `npm run modbus -- run <projeto.json>` | no Node | testes automatizados, CI, rodar sem tela |

```
 seu software ──Modbus TCP :5020──▶ bridge (Node) ◀──WebSocket :5021──▶ aba do QuadroLab (Web Worker)
```

O navegador não consegue abrir um servidor TCP, por isso existe o bridge. A aba envia ao bridge, a cada mudança, uma **imagem** com todos os endereços. O bridge responde as leituras na hora com essa imagem e repassa as escritas para a simulação. A latência é de 1 a 2 ciclos de varredura.

### Bridge passo a passo

1. `npm run bridge` (opções: `--port 5020`, `--ws-port 5021` e `--host 0.0.0.0` para liberar na rede).
2. Na interface (`npm run dev`, em http://localhost:5173), clique em **Modbus** → **Conectar**. A escolha fica salva no navegador.
3. Clique em **▶ Simular**.
4. No seu software, conecte em Modbus TCP `127.0.0.1:5020` usando o Unit ID mostrado no painel.

Detalhes:
- O WebSocket aceita só origens locais (localhost/127.0.0.1); para outras, use `--allow-origin <url>`.
- A versão hospedada da interface (fora da sua máquina) não consegue falar com o bridge, porque o navegador bloqueia. Rode a interface localmente.
- Só uma aba fica conectada por vez; a mais recente assume o bridge.

### Interface publicada (GitHub Pages) com o bridge local

Por segurança, o bridge só aceita a interface vinda de `localhost`, para que uma página qualquer aberta no navegador não comande o CLP. Para usar o app publicado com o bridge na sua máquina, libere a origem dele:

```
npm run bridge -- --allow-origin https://accorsirodrigo.github.io
```

- Pode colar a URL completa: só esquema + host + porta contam. A opção pode ser repetida.
- O bridge escreve no terminal a origem de cada página recusada, já com o comando para liberar. A interface também mostra o comando com a origem dela.
- O navegador pode pedir permissão para a página acessar a rede local ou os apps deste dispositivo. É preciso permitir.
- Ambientes que bloqueiam a conexão por conta própria, como a prévia publicada no claude.ai, não funcionam com o bridge. Nesses casos, rode a interface localmente com `npm run dev`.

## Unit IDs

| Equipamento | Unit ID padrão | Configuração |
|---|---|---|
| Cada CLP do projeto (com mapa Modbus no manifesto) | 1, 2, 3… na ordem do projeto | `modbus.plcUnits: { "PLC1": 5 }` |
| Mapa manual (`modbus.bindings`) | primeiro livre após os CLPs (1 se não houver CLP) | `modbus.unitId` |

Os Unit IDs 0 e 255 respondem como o primeiro equipamento (clientes que não configuram o ID).

## Mapa padrão do CLP (`plc-generic-4di4do`)

Endereços base 0 no protocolo. "Notação" é a convenção 1-based usada em SCADA/IHM.

| Área | Tabela | Endereço | Notação | Tipo | Acesso |
|---|---|---|---|---|---|
| I0..I3 | Discrete inputs | 0–3 | 10001–10004 | bool | leitura |
| Q0..Q3 | Coils | 0–3 | 00001–00004 | bool | leitura (escrita → exceção 02) |
| M0..M7 | Coils | 100–107 | 00101–00108 | bool | leitura/escrita |
| MW0..MW15 | Holding registers | 0–15 | 40001–40016 | INT16 com sinal | leitura/escrita |
| MD0..MD15 | Holding registers | 100–131 | 40101–40132 | FLOAT32 (2 regs cada) | leitura/escrita |
| AI0, AI1 (bruto) | Input registers | 0–1 | 30001–30002 | INT16 0–27648 | leitura |
| AI0, AI1 (engenharia) | Input registers | 100–103 | 30101–30104 | FLOAT32 (2 regs) | leitura |
| T0..T3 decorrido | Input registers | 200–207 | 30201–30208 | UINT32 ms (2 regs) | leitura |
| AQ0.. (engenharia) | Input registers | 300+ | 30301+ | FLOAT32 (2 regs) | leitura |
| C0..C7 valor atual (CV) | Input registers | 400–407 | 30401–30408 | INT16 com sinal | leitura |
| PID0, PID1: SP, PV, saída | Input registers | 500–511 | 30501–30512 | FLOAT32 (2 regs cada; 6 por malha) | leitura |

**Com módulos de expansão** o mapa cresce na mesma ordem dos endereços do programa: I4.. continuam em discrete inputs 4.., Q4.. em coils 4.., AI2.. em IR 2.. (bruto) e 104.. (float), AQ em IR 300+. Com até 8 módulos DO8 as saídas chegam a Q67 (coil 67), antes das memórias M em 100. Se um CLP personalizado fizer áreas se sobreporem, o painel Modbus acusa.

- **Analógica bruta**: a faixa nominal vira 0–27648 (padrão Siemens S7). 0–10 V → 0–27648, e 4–20 mA → 0–27648 (4 mA = 0). Sinal inválido (fio rompido, fora de 3,6–21 mA, sem simulador) vale **32767**.
- **Analógica em float**: valor em V ou mA, IEEE-754. Sinal inválido vale **NaN**.
- **Ordem das words** (float32/uint32): `ABCD` (word alta primeiro, o padrão) ou `CDAB` (word swap), em `modbus.wordOrder` ou no painel Modbus.
- **Q é do programa**: o CLP reescreve as saídas a cada ciclo, por isso a escrita é recusada. Para comandar o CLP, escreva em **M** (comandos) ou **MW** (setpoints) e leia no programa.
- **Escritas** valem a partir do próximo ciclo de varredura.
- **Contadores e PID** são só leitura: PIDx ocupa 6 registradores a partir de `pidFloat + 6·x` (SP, PV, saída). PV inválido = NaN. Para ajustar setpoint/ganhos pelo SCADA, aponte o bloco para uma MD (`"sp": "MD0"`, float32 no HR 100) ou MW e escreva no holding register.
- **MD (REAL)**: MDx ocupa 2 holding registers a partir de `reals + 2·x` (área opcional `modbus.reals` no manifesto, obrigatória quando há `memoryReals`), na ordem de words do projeto (`wordOrder`). Escreva os dois registradores com FC16; com FC06 numa metade, a outra é mantida. NaN/infinito é recusado (exceção 03). Áreas opcionais no manifesto (`counterValue`, `pidFloat`); com até 8 módulos AQ2 as AQ vão até o IR 333, antes dos contadores em 400.

O mapa vem do manifesto (`plc-runtime.modbus`). Um CLP de outro fabricante, com outro layout, é só outro manifesto; a validação recusa áreas sobrepostas.

## Mapa manual (botões, sensores, qualquer estado)

Para expor componentes fora do CLP:

```json
"modbus": {
  "bindings": [
    { "table": "coil",           "address": 0, "ref": "S1.pressed",  "description": "Botão LIGA" },
    { "table": "discrete-input", "address": 0, "ref": "K1.energized" },
    { "table": "holding-register", "address": 0, "ref": "AI-S1.value" }
  ]
}
```

| Tabela | Acesso | `ref` precisa ser |
|---|---|---|
| `coil` | L/E | estado boolean com `control` |
| `discrete-input` | L | estado boolean |
| `holding-register` | L/E | estado com `control` (number; boolean vira 0/1) |
| `input-register` | L | qualquer estado (INT16) |

Um botão momentâneo via Modbus fica pressionado ao escrever 1 até que se escreva 0.

## Funções e exceções

Funções suportadas: 01 Read Coils · 02 Read Discrete Inputs · 03 Read Holding Registers · 04 Read Input Registers · 05 Write Single Coil · 06 Write Single Register · 15 Write Multiple Coils · 16 Write Multiple Registers.

| Exceção | Quando |
|---|---|
| 01 Illegal Function | função não suportada |
| 02 Illegal Data Address | escrita em endereço não mapeado ou somente leitura |
| 03 Illegal Data Value | quantidade ou valor inválido |
| 0A Gateway Path Unavailable | Unit ID não existe no projeto |
| 0B Gateway Target Failed | CLP sem alimentação, simulação parada ou aba desconectada do bridge |

Ler um endereço não mapeado devolve 0, o que facilita o polling em bloco.

## Exemplos de leitura (seu software)

```text
FC04  unit 1  addr 100  qty 2   → AI0 em V (float32 ABCD)
FC03  unit 1  addr 0    qty 16  → MW0..MW15
FC05  unit 1  addr 100  FF00    → M0 = 1 (comando)
FC06  unit 1  addr 1    0x01F4  → MW1 = 500 (setpoint)
FC16  unit 1  addr 100  0x4248 0x0000 → MD0 = 50.0 (float32 ABCD)
```

## Exemplo de cliente em Rust

`clients/rust-scada` é um SCADA mínimo em Rust (egui + tokio-modbus) que lê I, Q, M e as analógicas do mapa acima, mostra sinaleiros e escreve memórias M. Útil como ponto de partida para um software próprio e para conferir o mapa. Veja o README da pasta (`cargo run --release -- 127.0.0.1 5020 1`).
