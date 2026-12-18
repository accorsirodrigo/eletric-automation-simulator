# SCADA de exemplo em Rust (egui + tokio-modbus)

Cliente Modbus TCP para o CLP do QuadroLab: mostra sinaleiros, entradas e saídas digitais, analógicas e permite comandar memórias M. Serve de ponto de partida para um software de supervisão próprio.

![SCADA em Rust conectado ao exemplo de partida com alarme](docs/scada.png)

## Rodar

1. No QuadroLab (raiz do repositório):
   ```
   npm run bridge          # Modbus TCP em 127.0.0.1:5020
   npm run dev             # abra o app, carregue um exemplo com CLP, Modbus → Conectar e ▶ Simular
   ```
   Sem navegador, o CLP também roda direto no terminal:
   `npm run modbus -- run examples/clp-st-partida-alarme.project.json`
2. Aqui (`clients/rust-scada`):
   ```
   cargo run --release                       # escolha host/porta/unit e clique Conectar
   cargo run --release -- 127.0.0.1 5020 1   # já conecta ao abrir
   cargo run --example probe                 # teste sem interface (imprime um ciclo)
   ```
   No Windows, o `--release` gera um `.exe` sem janela de console em `target/release/quadrolab-scada.exe`.

## O que ele lê (mapa padrão do CLP, base 0 — ver docs/MODBUS.md)

| Painel | Modbus |
|---|---|
| Entradas I0..I7 | discrete inputs 0–7 (FC 02) |
| Saídas Q0..Q7 | coils 0–7 (FC 01) |
| Memórias M0..M7 | coils 100–107 (FC 01); botões escrevem com FC 05 |
| Analógicas AI0, AI1 | input registers 100–103, float32 ABCD (FC 04); NaN = falha de sinal |

Os sinaleiros e as faixas das barras vêm configurados para o exemplo `clp-st-partida-alarme` (em `ScadaApp::new`): **Parada liberada** (I0), **Em marcha** (Q0), **Alarme** (Q1, pisca) e **Nível alto** (M0). Com módulos de expansão, aumente as quantidades em `Config` (`inputs`, `outputs`, `analogs`).

## Estrutura

- `src/poller.rs`: thread de comunicação (runtime tokio próprio). Faz o polling a cada ciclo, reconecta sozinha a cada 2 s se a conexão cair, separa **erro de comunicação** (reconecta) de **exceção Modbus** (o equipamento respondeu e recusou: ex. 0x0B com a simulação parada, 0x0A com Unit ID inexistente) e publica um `Snapshot`.
- `src/main.rs`: interface egui. Só lê o `Snapshot` e envia `Command`s (conectar, desconectar, escrever M), então a tela nunca trava esperando a rede.
- `examples/probe.rs`: o mesmo poller sem interface, útil para testar a comunicação.

## Por que egui (e não Tauri) aqui

É Rust puro, um `cargo run` e pronto, bom para um exemplo e para ferramentas de engenharia. Para levar as telas React da IHM do QuadroLab para um app Windows, o caminho natural é Tauri, reaproveitando este `poller.rs` como backend.
