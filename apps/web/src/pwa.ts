/**
 * PWA: registra o service worker (só no build de produção) e expõe o aviso de "nova versão"
 * e o convite de instalação (beforeinstallprompt, quando o navegador oferece).
 */
import { useEffect, useState } from 'react';

type Listener = () => void;
const listeners = new Set<Listener>();
let waiting: ServiceWorker | undefined;
let installEvent: (Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }) | undefined;
let reloading = false;

function emit() {
  for (const l of listeners) l();
}

function trackWaiting(reg: ServiceWorkerRegistration) {
  const set = (w: ServiceWorker | null | undefined) => {
    // só avisa se já havia uma versão controlando a página (na 1ª visita não há o que atualizar)
    if (w && navigator.serviceWorker.controller) {
      waiting = w;
      emit();
    }
  };
  set(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const sw = reg.installing;
    sw?.addEventListener('statechange', () => {
      if (sw.state === 'installed') set(sw);
    });
  });
}

export function registerServiceWorker() {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e as typeof installEvent;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    installEvent = undefined;
    emit();
  });
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  // relativo ao index.html: funciona na raiz e em subcaminhos (GitHub Pages)
  navigator.serviceWorker
    .register('./sw.js')
    .then((reg) => {
      trackWaiting(reg);
      // procura versão nova de hora em hora e ao voltar para a aba
      setInterval(() => void reg.update().catch(() => undefined), 60 * 60 * 1000);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void reg.update().catch(() => undefined);
      });
    })
    .catch((e: unknown) => console.warn('Service worker não registrado.', e));
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!reloading) return;
    location.reload();
  });
}

/** Ativa a versão nova e recarrega esta janela. */
export function applyUpdate() {
  if (!waiting) return;
  reloading = true;
  waiting.postMessage({ type: 'SKIP_WAITING' });
}

export async function promptInstall(): Promise<void> {
  const e = installEvent;
  if (!e) return;
  installEvent = undefined;
  emit();
  await e.prompt();
}

export function usePwa(): { updateAvailable: boolean; canInstall: boolean } {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((x) => x + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return { updateAvailable: !!waiting, canInstall: !!installEvent };
}
