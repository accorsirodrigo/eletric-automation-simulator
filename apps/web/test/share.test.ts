import { describe, expect, it } from 'vitest';
import type { Project } from '@quadrolab/core';
import { SHARE_MAX_BYTES, isShareHash, readShareHash, shareLink } from '../src/share';

const project: Project = {
  formatVersion: 1,
  name: 'Caixa d’água — ção',
  components: [{ id: 'G', type: 'power-supply-220vac', position: { x: 10, y: 20 } }],
  wires: [],
};
const hashOf = (link: string) => link.slice(link.indexOf('#'));

describe('compartilhar por link', () => {
  it('leva o projeto inteiro no fragmento e volta igual', async () => {
    const link = await shareLink('https://exemplo.test/app/', project);
    expect(link.startsWith('https://exemplo.test/app/#p=1.')).toBe(true);
    expect(isShareHash(hashOf(link))).toBe(true);
    expect(hashOf(link).slice(5)).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(JSON.parse(await readShareHash(hashOf(link)))).toEqual(project);
  });

  it('recusa link cortado, de outra versão ou grande demais', async () => {
    const hash = hashOf(await shareLink('', project));
    await expect(readShareHash(hash.slice(0, -20))).rejects.toThrow('corrompido');
    await expect(readShareHash('#p=9.abc')).rejects.toThrow('corrompido');
    const bomb = await shareLink('', { ...project, name: 'a'.repeat(SHARE_MAX_BYTES + 1) });
    await expect(readShareHash(bomb)).rejects.toThrow('grande demais');
  });
});
