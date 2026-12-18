# ADR 0008 — Projetos em IndexedDB e PWA offline sem dependências

## Contexto
O app guardava um único autosave em `localStorage` (`quadrolab:project:v1`): limite de ~5 MB por origem, gravação síncrona (trava a UI em projetos grandes) e nenhuma lista de projetos. Além disso, o site só funcionava com rede na primeira carga de cada visita, contrariando o princípio local-first. As janelas auxiliares (`#hmi`, `#plc=<tag>`) liam o projeto dessa mesma chave.

## Decisão
- **IndexedDB nativo, sem biblioteca.** Banco `quadrolab` v1 com três stores:
  - `projects` (keyPath `id`): resumo — nome, `createdAt`, `updatedAt`, nº de componentes. A lista lê só isto.
  - `projectData` (chave = id): o projeto completo, gravado na mesma transação do resumo.
  - `meta`: `currentId` (último aberto) e `legacyMigrated`.
- **Lógica pura em `apps/web/src/persistence/repository.ts`** sobre a interface `StorageBackend`, com três implementações: IndexedDB (`idb.ts`), `localStorage` (fallback quando o IndexedDB falha ou não responde em 4 s, ex.: modos privados antigos; forçável com `?storage=localstorage`) e memória (testes e último recurso). Testada no Vitest sem `fake-indexeddb`.
- **Migração automática, uma vez:** se existir o autosave antigo, ele vira um projeto da lista e o atual. A chave antiga **não é apagada** (cópia de segurança).
- **Salvar só o que foi alterado:** abrir um exemplo ou "Novo" não cria entrada; o projeto entra na lista na primeira edição. Abrir arquivo salva na hora. Trocar de projeto zera o desfazer (o anterior continua na lista).
- **Janelas auxiliares:** continuam recebendo o projeto ao vivo pelo `BroadcastChannel` (a mensagem `project` agora leva o `id`); sem a principal aberta, leem o projeto atual do repositório. A IHM grava edições de telas no mesmo registro.
- **Service worker próprio, sem Workbox/vite-plugin-pwa.** Um plugin de ~40 linhas no `vite.config.ts` (`apps/web/pwa/vite-plugin-sw.ts`) lista, no fim do build, todos os arquivos do `dist` (assets com hash, `index.html`, `public/`) e gera `dist/sw.js` a partir de `pwa/sw.template.js`, com a versão = hash do conteúdo.
  - Pré-cache completo na instalação; navegação responde com o `index.html` da versão; demais GET da mesma origem e do escopo: cache primeiro, rede como reserva. Nada fora do escopo é interceptado; o WebSocket do bridge Modbus não passa por service worker.
  - `clients.claim()` na ativação: a primeira visita já fica offline sem recarregar.
  - Versão nova instala e **espera**; a página mostra "Nova versão disponível — Recarregar", que manda `SKIP_WAITING` e recarrega. Caches antigos (`quadrolab-*`) são apagados na ativação.
  - Registro relativo (`./sw.js`), então o escopo é a pasta do app: funciona na raiz (`npm run preview`) e em subcaminho (GitHub Pages). Só no build de produção; `npm run dev` não registra.
- **Manifest web** (`public/manifest.webmanifest`) com `start_url`/`scope` relativos, cores do tema escuro e ícones PNG 192/512 (+ maskable) e SVG. Botão **Instalar** aparece quando o navegador dispara `beforeinstallprompt`.

## Alternativas descartadas
- `idb`/`localforage`/`Dexie`: a API usada é pequena (get/put/delete/getAll em 3 stores); a dependência não se paga.
- `vite-plugin-pwa` (Workbox): traz dezenas de pacotes para um pré-cache estático simples.
- Espelhar o projeto em `localStorage` para as janelas auxiliares: manteria o limite de 5 MB que motivou a mudança.

## Consequências
- Projetos ficam no navegador/perfil; para outro computador continua valendo **Exportar**/**Abrir**.
- Nova store ou mudança de formato do banco → subir `DB_VERSION` e tratar em `onupgradeneeded`.
- Arquivo novo em `public/` entra no pré-cache automaticamente; recurso carregado de outra origem não funcionaria offline (hoje não há nenhum).
