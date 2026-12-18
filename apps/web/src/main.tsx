import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { HmiApp } from './hmi/HmiApp';
import { PlcWindowApp } from './plc/PlcWindowApp';
import { getRepository, legacyStorage } from './persistence/idb';
import { registerServiceWorker } from './pwa';
import { welcomeProject } from './store';
import './styles.css';
import './hmi/hmi.css';

// janelas auxiliares do mesmo app: #hmi (IHM) e #plc=<tag> (editor do CLP)
const hash = location.hash;
const plcTag = hash.startsWith('#plc=') ? decodeURIComponent(hash.slice(5)) : undefined;
const root = createRoot(document.getElementById('root')!);

registerServiceWorker();

if (hash === '#hmi') {
  root.render(<StrictMode><HmiApp /></StrictMode>);
} else if (plcTag) {
  root.render(<StrictMode><PlcWindowApp tag={plcTag} /></StrictMode>);
} else {
  // abre o armazenamento (IndexedDB), migra o autosave antigo e carrega o último projeto antes de montar a UI
  void (async () => {
    const repo = await getRepository();
    const initial = await repo.bootstrap(legacyStorage(), welcomeProject).catch((e: unknown) => {
      console.error(e);
      return { id: undefined, project: welcomeProject() };
    });
    root.render(<StrictMode><App repo={repo} initial={initial} /></StrictMode>);
  })();
}
