# QuadroLab 1.0 — Handoff ao Codex

## Contexto

Criamos o QuadroLab 0.5 como prova de conceito em HTML offline: quadro elétrico visual com 23 componentes e 107 bornes documentados, trilhos DIN, conexões, CLP genérico, Ladder, sensores analógicos, import/export JSON, interface mobile e placa redimensionável. O HTML está preservado na pasta prototype do pacote completo. Há testes programáticos de lógica reportados, mas não validação visual completa em Android real.

O próximo passo não é continuar adicionando código ao HTML: iniciar um projeto modular, extensível e mantido em Git. Os documentos do ZIP são a referência; as propostas futuras não foram implementadas.

## Direção decidida

- React + Vite + TypeScript, monorepo com workspaces, engine desacoplada em Web Worker, inicialmente TypeScript; Rust/WebAssembly somente se houver motivo comprovado.
- Registro de componentes versionados, manifestos declarativos JSON e primitivas confiáveis. Novo dispositivo composto por comportamentos existentes deve ser importável sem mudar/recompilar o frontend.
- UI agnóstica ao modelo: desenha terminais, skins, indicadores, formulários e ações descritos no manifesto.
- Engine elétrica lógica, scheduler determinístico em tempo virtual, domínios de sinais explícitos e integração por adapters de runtimes.
- CLP Ladder + Structured Text inicialmente, evoluir FBD/SFC e C# em runtime próprio; Arduino Uno com emulação AVR e firmware HEX, C/C++ e compilação opcional depois, outros MCUs futuramente.
- Mobile como requisito P0, não adaptação posterior. Preservar zoom, pinça, seleção de bornes via lista e gavetas.
- Local-first, IndexedDB, backups JSON versionados, PWA. Hospedagem estática Cloudflare Pages preferencial ou Vercel conforme termos do plano. Backend opcional para sincronização e compilação isolada.
- Não usar serviços pagos, segredos ou deploy sem aprovação. Não executar código arbitrário em manifesto, UI ou serverless comum.
- Produto didático/virtual; não é ECAD certificado, simulador físico validado ou sistema de segurança funcional.

## Instrução inicial sugerida para colar no Codex

> Vamos iniciar o QuadroLab 1.0 a partir do pacote de documentação. Leia AGENTS.md, README.md, SPECIFICATION.md, ARCHITECTURE.md, COMPONENT-SDK.md, ROADMAP.md, TESTING.md e os documentos em docs/. Examine prototype/quadro-lab-v05.html como referência funcional; preserve-o sem alterações. Inspecione o repositório atual e registre dúvidas ou decisões arquiteturais em ADRs.
>
> Trabalhe inicialmente apenas nas fases F0 e F1. Crie a estrutura mínima do monorepo, contratos TypeScript e JSON Schema, registry e engine de simulação headless com testes. Não implemente todas as funcionalidades de uma vez nem instale dependências futuras. Comece com fonte CC, botões NA/NF, relé, lâmpada e borne, incluindo partida com retenção e parada. Demonstre que uma variante de relé pode ser carregada por manifesto sem alteração ou recompilação da UI. Escreva os testes e execute os comandos reais de lint, typecheck, test e build antes de avançar. Reporte o que foi feito, decisões pendentes e testes realmente executados. Não publique, faça push, conecte serviços ou incorra custos sem solicitação.
>
> A meta é um projeto manutenível, não uma cópia monolítica do protótipo. Após validar essa base, evolua para a bancada mobile e depois para Ladder/ST e catálogo completo, respeitando o ROADMAP.

## Entrega

Descompactar o pacote de documentação na raiz do repositório ou em branch dedicada. O arquivo README.md indica toda a ordem de leitura. Não há implementação 1.0 neste pacote.
