import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ComponentRegistry, ManifestValidationError, type Project } from '@quadrolab/core';
import { createRegistryFromDir, loadProjectFile } from '@quadrolab/core/node';
import { Simulation } from '../src';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const registry = () => createRegistryFromDir(join(root, 'components'));
const partida = () => loadProjectFile(join(root, 'examples/partida-retencao.project.json'));

describe('registro de componentes', () => {
  it('validador gerado está em sincronia com o schema', async () => {
    const { generateValidator } = await import('../../../scripts/gen-validator');
    expect(readFileSync(join(root, 'packages/core/src/generated/manifest-validator.js'), 'utf8')).toBe(generateValidator());
  });

  it('carrega e valida todos os manifestos de components/', () => {
    const r = registry();
    expect(r.list().length).toBeGreaterThanOrEqual(20);
    expect(r.get('relay-24vdc-1no1nc').documentation).toContain('Contato auxiliar NA');
  });

  it('rejeita manifesto com referência a borne inexistente', () => {
    const bad = structuredClone(registry().get('pushbutton-no')) as unknown as Record<string, unknown>;
    bad.id = 'broken-button';
    bad.behaviors = [{ type: 'contact', terminals: ['13', '99'], normallyClosed: false, controlledBy: 'pressed' }];
    expect(() => new ComponentRegistry().register(bad)).toThrow(ManifestValidationError);
  });

  it('rejeita carga escrevendo em estado controlável pelo usuário', () => {
    const bad = structuredClone(registry().get('pilot-lamp-24vdc-green')) as unknown as {
      id: string;
      states: { control?: unknown }[];
    };
    bad.id = 'lamp-bad';
    bad.states[0]!.control = { kind: 'toggle' };
    expect(() => new ComponentRegistry().register(bad)).toThrow(/não pode ter control/);
  });
});

describe('partida com retenção (selo)', () => {
  it('liga, sela, desliga', () => {
    const sim = new Simulation(registry(), partida());
    expect(sim.getState('K1', 'energized')).toBe(false);
    expect(sim.getState('H1', 'lit')).toBe(false);

    sim.setState('S1', 'pressed', true);
    expect(sim.getState('K1', 'energized')).toBe(true);
    expect(sim.getState('H1', 'lit')).toBe(true);

    sim.setState('S1', 'pressed', false); // selo mantém
    expect(sim.getState('K1', 'energized')).toBe(true);

    sim.setState('S0', 'pressed', true); // desliga
    expect(sim.getState('K1', 'energized')).toBe(false);
    expect(sim.getState('H1', 'lit')).toBe(false);

    sim.setState('S0', 'pressed', false); // não religa sozinho
    expect(sim.getState('K1', 'energized')).toBe(false);
    expect(sim.lastResult.faults).toEqual([]);
  });

  it('expõe potenciais por borne para a UI', () => {
    const sim = new Simulation(registry(), partida());
    expect(sim.potentialsAt('S1', '13')).toEqual(['G1+']);
    expect(sim.potentialsAt('K1', 'A2')).toEqual(['G1-']);
    expect(sim.potentialsAt('K1', 'A1')).toEqual([]);
  });

  it('é determinística: mesma sequência gera os mesmos eventos', () => {
    const run = () => {
      const sim = new Simulation(registry(), partida());
      const log: string[] = [];
      sim.onChange((c) => log.push(`${c.component}.${c.state}=${String(c.value)}`));
      sim.setState('S1', 'pressed', true);
      sim.setState('S1', 'pressed', false);
      sim.setState('S0', 'pressed', true);
      return log;
    };
    expect(run()).toEqual(run());
  });

  it('recusa escrita em estado calculado', () => {
    const sim = new Simulation(registry(), partida());
    expect(() => sim.setState('K1', 'energized', true)).toThrow(/somente leitura/);
  });
});

describe('falhas', () => {
  it('detecta curto-circuito e não energiza cargas daquela fonte', () => {
    const p = partida();
    p.wires.push({ id: 'CURTO', from: { component: 'G1', terminal: 'L+' }, to: { component: 'X1', terminal: '1' } });
    const sim = new Simulation(registry(), p);
    sim.setState('S1', 'pressed', true);
    expect(sim.lastResult.faults.map((f) => f.kind)).toContain('short-circuit');
    expect(sim.getState('K1', 'energized')).toBe(false);
  });

  it('detecta oscilação (bobina alimentada pelo próprio NF — "cigarra")', () => {
    const p: Project = {
      formatVersion: 1,
      name: 'cigarra',
      components: [
        { id: 'G1', type: 'power-supply-24vdc' },
        { id: 'K1', type: 'relay-24vdc-1no1nc' },
      ],
      wires: [
        { id: 'a', from: { component: 'G1', terminal: 'L+' }, to: { component: 'K1', terminal: '21' } },
        { id: 'b', from: { component: 'K1', terminal: '22' }, to: { component: 'K1', terminal: 'A1' } },
        { id: 'c', from: { component: 'K1', terminal: 'A2' }, to: { component: 'G1', terminal: 'M' } },
      ],
    };
    const sim = new Simulation(registry(), p);
    expect(sim.lastResult.stable).toBe(false);
    expect(sim.lastResult.faults.map((f) => f.kind)).toContain('oscillation');
  });

  it('rejeita projeto com borne inexistente', () => {
    const p = partida();
    p.wires.push({ id: 'X', from: { component: 'K1', terminal: '99' }, to: { component: 'G1', terminal: 'M' } });
    expect(() => new Simulation(registry(), p)).toThrow(/K1\.99/);
  });
});

describe('extensibilidade por manifesto', () => {
  it('variante de relé carregada em runtime funciona sem alterar código', () => {
    const r = registry();
    const variant = JSON.parse(readFileSync(new URL('./fixtures/relay-24vdc-4no.json', import.meta.url), 'utf8'));
    r.register(variant);

    const p = partida();
    p.components.find((c) => c.id === 'K1')!.type = 'relay-24vdc-4no';
    // selo agora pelo contato 43–44
    for (const w of p.wires) {
      if (w.to.component === 'K1' && w.to.terminal === '13') w.to.terminal = '43';
      if (w.from.component === 'K1' && w.from.terminal === '14') w.from.terminal = '44';
    }
    const sim = new Simulation(r, p);
    sim.setState('S1', 'pressed', true);
    sim.setState('S1', 'pressed', false);
    expect(sim.getState('K1', 'energized')).toBe(true);
    sim.setState('S0', 'pressed', true);
    expect(sim.getState('K1', 'energized')).toBe(false);
  });
});
