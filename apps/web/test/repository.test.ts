import { describe, expect, it } from 'vitest';
import type { Project } from '@quadrolab/core';
import { LEGACY_PROJECT_KEY, LocalStorageBackend, MemoryBackend, ProjectRepository, copyName, type StorageBackend } from '../src/persistence/repository';

const proj = (name: string, n = 0): Project =>
  ({ formatVersion: '1.0', name, components: Array.from({ length: n }, (_, i) => ({ id: `K${i}`, type: 'x' })), wires: [] }) as unknown as Project;

/** Storage em memória com a mesma API do localStorage. */
class FakeStorage implements Storage {
  private m = new Map<string, string>();
  quota = Infinity;
  get length() {
    return this.m.size;
  }
  clear() {
    this.m.clear();
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  setItem(k: string, v: string) {
    const used = [...this.m.entries()].reduce((a, [kk, vv]) => a + (kk === k ? 0 : kk.length + vv.length), 0);
    if (used + k.length + v.length > this.quota) throw new DOMException('cheio', 'QuotaExceededError');
    this.m.set(k, v);
  }
}

function setup(backend: StorageBackend = new MemoryBackend()) {
  let t = 1000;
  let n = 0;
  const repo = new ProjectRepository(backend, { now: () => (t += 10), newId: () => `p${++n}` });
  return { repo, backend };
}

for (const [label, make] of [
  ['memória', () => new MemoryBackend()],
  ['localStorage', () => new LocalStorageBackend(new FakeStorage())],
] as const) {
  describe(`ProjectRepository (${label})`, () => {
    it('cria, salva, lista (mais recente primeiro) e carrega', async () => {
      const { repo } = setup(make());
      const a = await repo.create(proj('A', 2));
      const b = await repo.create(proj('B'));
      expect((await repo.list()).map((s) => s.id)).toEqual([b, a]);
      await repo.save(a, proj('A editado', 3));
      const list = await repo.list();
      expect(list[0]).toMatchObject({ id: a, name: 'A editado', components: 3 });
      expect(list[0]!.createdAt).toBeLessThan(list[0]!.updatedAt);
      expect((await repo.load(a))?.name).toBe('A editado');
    });

    it('renomeia, duplica e exclui (limpando o atual)', async () => {
      const { repo } = setup(make());
      const a = await repo.create(proj('Partida'));
      await repo.setCurrent(a);
      expect((await repo.rename(a, 'Partida direta'))?.name).toBe('Partida direta');
      const c1 = await repo.duplicate(a);
      const c2 = await repo.duplicate(a);
      expect((await repo.load(c1!))?.name).toBe('Partida direta (cópia)');
      expect((await repo.load(c2!))?.name).toBe('Partida direta (cópia 2)');
      await repo.remove(a);
      expect(await repo.load(a)).toBeUndefined();
      expect(await repo.currentId()).toBeUndefined();
      expect((await repo.list()).length).toBe(2);
    });

    it('bootstrap: atual → mais recente → fallback não salvo', async () => {
      const { repo } = setup(make());
      expect(await repo.bootstrap(undefined, () => proj('Boas-vindas'))).toEqual({ project: proj('Boas-vindas') });
      const a = await repo.create(proj('A'));
      const b = await repo.create(proj('B'));
      expect((await repo.bootstrap(undefined, () => proj('x'))).id).toBe(b);
      await repo.setCurrent(a);
      expect((await repo.bootstrap(undefined, () => proj('x'))).id).toBe(a);
    });

    it('migra o autosave antigo uma única vez, sem apagar a chave antiga', async () => {
      const { repo } = setup(make());
      const legacy = new FakeStorage();
      legacy.setItem(LEGACY_PROJECT_KEY, JSON.stringify(proj('Meu quadro', 4)));
      const first = await repo.bootstrap(legacy, () => proj('x'));
      expect(first.project.name).toBe('Meu quadro');
      expect(first.id).toBeDefined();
      expect(legacy.getItem(LEGACY_PROJECT_KEY)).not.toBeNull();
      // segunda abertura: não duplica
      await repo.bootstrap(legacy, () => proj('x'));
      expect((await repo.list()).length).toBe(1);
    });

    it('ignora autosave antigo corrompido e marca a migração', async () => {
      const { repo } = setup(make());
      const legacy = new FakeStorage();
      legacy.setItem(LEGACY_PROJECT_KEY, '{não é json');
      expect(await repo.migrateLegacy(legacy)).toBeUndefined();
      expect((await repo.list()).length).toBe(0);
      expect(legacy.getItem(LEGACY_PROJECT_KEY)).toBe('{não é json');
    });
  });
}

describe('LocalStorageBackend', () => {
  it('cota estourada não corrompe o índice', async () => {
    const storage = new FakeStorage();
    const { repo } = setup(new LocalStorageBackend(storage));
    const a = await repo.create(proj('A'));
    storage.quota = storage.getItem(LocalStorageBackend.INDEX)!.length + 400;
    await expect(repo.save(a, proj('A'.repeat(2000)))).rejects.toThrow();
    expect((await repo.list()).map((s) => s.name)).toEqual(['A']);
  });
});

describe('copyName', () => {
  it('numera cópias', () => {
    expect(copyName('X', [])).toBe('X (cópia)');
    expect(copyName('X', ['X (cópia)', 'X (cópia 2)'])).toBe('X (cópia 3)');
  });
});
