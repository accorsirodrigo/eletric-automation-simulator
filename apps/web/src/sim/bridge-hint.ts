/**
 * Mensagem quando o WebSocket do bridge não abre. O navegador não diz se o bridge está
 * desligado ou se recusou a página pela origem, então, fora do localhost, já sugerimos
 * o --allow-origin com a origem desta página.
 */
const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

export function bridgeUnreachableMessage(origin: string = globalThis.location?.origin ?? ''): string {
  if (!origin || origin === 'null' || LOCAL.test(origin)) return 'Bridge não encontrado. Rode `npm run bridge`.';
  return `Bridge não encontrado ou recusou esta página. Rode \`npm run bridge -- --allow-origin ${origin}\` e permita o acesso à rede local se o navegador pedir.`;
}
