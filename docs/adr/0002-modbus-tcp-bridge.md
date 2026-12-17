# ADR 0002 — Modbus TCP via processo local (bridge)

**Status:** aceito · 2026-12-17 · detalhado pela ADR 0004 (mapa do CLP, Unit IDs, bridge por imagem)

## Contexto
O usuário precisa testar seu software externo contra o CLP/quadro simulado. O browser não consegue escutar TCP, e Modbus RTU exigiria porta serial virtual.

## Decisão
- Modbus **TCP**, servidor próprio sem dependências (`node:net`), funções 01–06, 15, 16.
- O servidor fala só protocolo; um `ModbusDataModel` decide o significado dos endereços (`SimulationModbusAdapter`, `MemoryDataModel`, futuramente o CLP).
- Mapa de endereços declarado no projeto (`modbus.bindings`), validado contra os estados dos componentes.
- Fase atual: CLI roda a simulação headless em Node.
- Fase web: o mesmo processo vira bridge — a aba conecta em `ws://127.0.0.1:<porta>` e sincroniza a imagem de I/O. A simulação continua no browser (fonte da verdade); o bridge só repassa leituras/escritas.
- Futuro: distribuir o bridge junto do app desktop (Tauri) para não exigir Node instalado.

## Consequências
- Funciona com qualquer cliente Modbus TCP padrão.
- Na web, o usuário precisa rodar o bridge localmente para usar Modbus (o resto continua 100% no browser).
- Escuta em 127.0.0.1 por padrão; expor na rede é opt-in (`--host 0.0.0.0`).
