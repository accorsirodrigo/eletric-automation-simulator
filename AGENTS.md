# AGENTS.md — regras de desenvolvimento

Vale para pessoas e agentes (Claude, Codex etc.).

## Princípios inegociáveis

1. **UI e engine não conhecem tipos de componente.** Nada de `if (type === 'relay')`. Comportamento vem do manifesto, composto por behaviors primitivos da engine.
2. **Manifesto é declarativo.** Nunca executar código vindo de manifesto, projeto ou arquivo importado. Única exceção: firmware de microcontrolador (Intel HEX) roda só dentro do emulador AVR isolado, nunca no host — ver [ADR 0011](docs/adr/0011-firmware-como-dado-em-emulador.md).
3. **Engine headless e determinística.** `packages/engine` não importa DOM, React, `node:*` nem relógio real. Mesma entrada → mesmos eventos.
4. **`core` é portável.** `packages/core/src/index.ts` roda em browser e Node. Código só-Node fica em `core/src/node.ts` ou em `packages/modbus`.
5. **Local-first / offline.** Nenhum recurso obrigatório depende de servidor ou serviço pago.
6. **Mobile é P0** quando a UI existir: toque, pinça, seleção de bornes por lista.
7. **Versionar formatos.** `schemaVersion` do manifesto, `formatVersion` do projeto, `version` (SemVer) de cada componente. Mudou conteúdo → incrementa versão.

## Fluxo

- **Trabalho em andamento:** leia `TRACKING.md` antes de começar e atualize-o ao fim de cada passo (plano, decisões, próximo passo, log). É o que permite outro agente assumir no meio.
- Antes de concluir qualquer tarefa: `npm run check` (typecheck + validação + testes). Reportar o que de fato rodou.
- Novo behavior na engine → teste unitário + atualização do schema (`core/src/schema.ts`), dos tipos e de `docs/COMPONENT-SDK.md`.
- Novo componente → `components/<id>/manifest.json` + `docs.md`; deve passar em `npm run validate:components`. Se compuser behaviors existentes, **não deve exigir mudança de código**. Para componentes físicos, use a skill `.claude/skills/novo-componente` (entrevista + receitas + teste rápido).
- Decisão arquitetural relevante → novo ADR em `docs/adr/`.
- Novo comando, script, opção de CLI, recurso visível ou mudança no mapa Modbus → atualizar o `README.md` (e o doc específico) **no mesmo PR**.
- Não editar `prototype/`.
- Não publicar, fazer push, configurar serviços pagos ou adicionar segredos sem pedido explícito.
- Não instalar dependências "para o futuro"; só quando a fase precisar.

## Convenções

- TypeScript estrito, ESM, imports sem extensão (moduleResolution Bundler).
- Textos de UI e mensagens de erro em português; identificadores em inglês.
- Endereços Modbus base 0 nos arquivos; a doc indica a notação 1-based equivalente.
