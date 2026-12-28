/**
 * Projeto inteiro dentro do link: JSON comprimido (deflate) em base64url no fragmento `#p=`.
 * Sem servidor — o fragmento nem é enviado na requisição. Sem DOM aqui (testável em Node).
 */
import type { Project } from '@quadrolab/core';

/** Prefixo do fragmento; o `1.` versiona a codificação. */
export const SHARE_PREFIX = '#p=1.';
/** Limite do JSON descomprimido: barra links montados para estourar a memória. */
export const SHARE_MAX_BYTES = 4 * 1024 * 1024;

async function pipe(data: Uint8Array, stream: CompressionStream | DecompressionStream, limit = Infinity): Promise<Uint8Array> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(stream).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Error('Projeto do link grande demais.');
    }
    chunks.push(value);
  }
  return new Uint8Array(await new Blob(chunks as BlobPart[]).arrayBuffer());
}

/** Link completo a partir do endereço do app (sem fragmento). */
export async function shareLink(base: string, project: Project): Promise<string> {
  const bytes = await pipe(new TextEncoder().encode(JSON.stringify(project)), new CompressionStream('deflate-raw'));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return `${base}${SHARE_PREFIX}${btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}

export const isShareHash = (hash: string) => hash.startsWith('#p=');

/** JSON do projeto contido no fragmento (ainda não validado). */
export async function readShareHash(hash: string): Promise<string> {
  const broken = 'Link de projeto incompleto ou corrompido.';
  if (!hash.startsWith(SHARE_PREFIX)) throw new Error(broken);
  try {
    const bin = atob(hash.slice(SHARE_PREFIX.length).replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return new TextDecoder().decode(await pipe(bytes, new DecompressionStream('deflate-raw'), SHARE_MAX_BYTES));
  } catch (e) {
    throw new Error((e as Error).message.startsWith('Projeto do link') ? (e as Error).message : broken);
  }
}
