import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createRegistryFromDir, loadProjectFile } from '@quadrolab/core/node';
import { Simulation } from '../src';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const registry = createRegistryFromDir(`${root}components`);
const AUTO = 2;
const SEMI = 0;
const MANUAL = 1;

function bench(mode: number, level = 50) {
  const sim = new Simulation(registry, loadProjectFile(`${root}examples/bomba-caixa-220v-3-modos.project.json`));
  sim.setState('TK', 'level', level);
  sim.setState('SEL', 'position', mode);
  const press = (id: string) => {
    sim.setState(id, 'pressed', true);
    sim.setState(id, 'pressed', false);
  };
  return { sim, press, on: () => sim.getState('M', 'running') };
}

describe('exemplo: bomba da caixa em três modos', () => {
  it('manual: liga e desliga só pelos botões, mesmo com a caixa cheia', () => {
    const { sim, press, on } = bench(MANUAL);
    expect(on()).toBe(false);
    press('SL');
    expect(on()).toBe(true);
    sim.advance(60_000);
    expect(sim.getState('TK', 'full')).toBe(true);
    expect(on()).toBe(true);
    press('SD');
    expect(on()).toBe(false);
  });

  it('semi: liga no botão só com a boia pedindo água e desliga ao encher', () => {
    const { sim, press, on } = bench(SEMI, 20);
    expect(on()).toBe(false);
    press('SL');
    expect(on()).toBe(true);
    sim.advance(30_000);
    expect(on()).toBe(false);
    press('SL'); // cheia: não parte
    expect(on()).toBe(false);
    sim.setState('TK', 'level', 50); // boia ainda em repouso
    press('SL');
    expect(on()).toBe(false);
    sim.setState('TK', 'level', 20);
    expect(on()).toBe(false); // não religa sozinha
    press('SL');
    expect(on()).toBe(true);
    press('SD');
    expect(on()).toBe(false);
  });

  it('automático: segue a boia e ignora o botão Liga', () => {
    const { sim, press, on } = bench(AUTO, 95);
    sim.setState('TK', 'level', 50);
    press('SL');
    expect(on()).toBe(false);
    sim.setState('TK', 'level', 20);
    expect(on()).toBe(true);
    sim.advance(30_000);
    expect(on()).toBe(false);
    sim.setState('TK', 'level', 20);
    expect(on()).toBe(true);
    expect(sim.lastResult.faults).toEqual([]);
  });

  it.each([MANUAL, SEMI, AUTO])('emergência, sobrecarga e disjuntor desligam na hora (modo %i)', (mode) => {
    for (const [id, state, value] of [['S0', 'latched', true], ['QM', 'on', false], ['FR', 'tripped', true]] as const) {
      const { sim, press, on } = bench(mode, 20);
      press('SL');
      expect(on()).toBe(true);
      sim.setState(id, state, value);
      expect(on()).toBe(false);
      sim.setState(id, state, !value);
      expect(on()).toBe(mode === AUTO); // manual e semi exigem apertar Liga de novo
    }
  });

  it('trocar de modo com a bomba ligada', () => {
    const out: Record<string, unknown> = {};
    for (const [from, to] of [[MANUAL, SEMI], [MANUAL, AUTO], [SEMI, MANUAL], [SEMI, AUTO], [AUTO, SEMI], [AUTO, MANUAL]] as const) {
      const { sim, press, on } = bench(from, 20);
      if (from !== AUTO) press('SL');
      sim.setState('SEL', 'position', to);
      out[`${from}>${to}`] = on();
      expect(sim.lastResult.faults).toEqual([]);
    }
    // quem já estava ligada continua: ao sair do automático, o selo do contator a mantém
    expect(Object.values(out)).toEqual([true, true, true, true, true, true]);
  });
});
