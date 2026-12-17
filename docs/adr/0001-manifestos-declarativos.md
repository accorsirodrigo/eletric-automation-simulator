# ADR 0001 — Componentes por manifesto declarativo + behaviors primitivos

**Status:** aceito · 2026-12-17

## Contexto
O protótipo 0.5 (HTML único) tem 23 tipos de componente com lógica embutida na UI. Adicionar um componente exige mexer em tudo.

## Decisão
- Cada tipo é um `manifest.json` validado por JSON Schema + validação semântica.
- O manifesto só **compõe** behaviors primitivos implementados na engine (`power-source`, `load`, `contact`, `bridge`; depois `timer`, `analog-*`, `plc-runtime`...).
- Nenhum código executável em manifesto.
- A engine é headless e determinística, em TypeScript; Rust/WASM só com benchmark que justifique.

## Consequências
- Variantes (relé 4NA, botão com 2 contatos) entram sem recompilar.
- Comportamento realmente novo exige um behavior novo na engine (com teste e atualização do schema).
- A UI precisa ser genérica: desenha a partir de terminais/estados/appearance.
