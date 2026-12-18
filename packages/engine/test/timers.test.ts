import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ComponentRegistry, validateManifest, type ComponentManifest, type Project } from '@quadrolab/core';
import { createRegistryFromDir, loadProjectFile } from '@quadrolab/core/node';
import { Simulation, type StateChange } from '../src';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const registry = createRegistryFromDir(join(root, 'components'));

const wire = (id: string, a: string, b: string) => {
  const [fc, ft] = a.split('.') as [string, string];
  const [tc, tt] = b.split('.') as [string, string];
  return { id, from: { component: fc, terminal: ft }, to: { component: tc, terminal: tt } };
};

/** G1 → S1 (chave) → KT1 A1-A2; contatos 15-18 → H1 (verde) e 15-16 → H2 (vermelho). */
function timerProject(type: string, delay = 2): Project {
  return {
    formatVersion: 1,
    name: 'temporizador',
    components: [
      { id: 'G1', type: 'power-supply-24vdc' },
      { id: 'S1', type: 'toggle-switch-no' },
      { id: 'KT1', type, states: { delay } },
      { id: 'H1', type: 'pilot-lamp-24vdc-green' },
      { id: 'H2', type: 'pilot-lamp-24vdc-red' },
    ],
    wires: [
      wire('w1', 'G1.L+', 'S1.13'),
      wire('w2', 'S1.14', 'KT1.A1'),
      wire('w3', 'KT1.A2', 'G1.M'),
      wire('w4', 'G1.L+', 'KT1.15'),
      wire('w5', 'KT1.18', 'H1.X1'),
      wire('w6', 'H1.X2', 'G1.M'),
      wire('w7', 'KT1.16', 'H2.X1'),
      wire('w8', 'H2.X2', 'G1.M'),
    ],
  };
}

describe('behavior timer (tempo virtual)', () => {
  it('TON: comuta só depois do tempo e volta na hora em que a bobina cai', () => {
    const sim = new Simulation(registry, timerProject('timer-relay-24vdc-on-delay', 2));
    expect(sim.lastResult.faults).toEqual([]);
    expect(sim.getState('H2', 'lit')).toBe(true);
    sim.setState('S1', 'on', true);
    // setState sem advance: tempo não anda, contagem começa em 0
    expect(sim.getState('KT1', 'energized')).toBe(true);
    expect(sim.getState('KT1', 'output')).toBe(false);
    expect(sim.getState('KT1', 'elapsed')).toBe(0);
    sim.advance(1999);
    expect(sim.getState('KT1', 'output')).toBe(false);
    expect(sim.getState('KT1', 'elapsed')).toBe(1999);
    sim.advance(1);
    expect(sim.getState('KT1', 'output')).toBe(true);
    expect(sim.getState('H1', 'lit')).toBe(true);
    expect(sim.getState('H2', 'lit')).toBe(false);
    sim.advance(5000);
    expect(sim.getState('KT1', 'elapsed')).toBe(2000); // limitado ao preset
    sim.setState('S1', 'on', false);
    expect(sim.getState('KT1', 'output')).toBe(false);
    expect(sim.getState('KT1', 'elapsed')).toBe(0);
    expect(sim.getState('H2', 'lit')).toBe(true);
  });

  it('TON: condição que cai antes do tempo cancela e recomeça do zero', () => {
    const sim = new Simulation(registry, timerProject('timer-relay-24vdc-on-delay', 2));
    sim.setState('S1', 'on', true);
    sim.advance(1500);
    sim.setState('S1', 'on', false);
    sim.advance(100);
    sim.setState('S1', 'on', true);
    sim.advance(1500);
    expect(sim.getState('KT1', 'output')).toBe(false);
    sim.advance(500);
    expect(sim.getState('KT1', 'output')).toBe(true);
  });

  it('TON: o ajuste de tempo vale por instância e pode mudar durante a contagem', () => {
    const sim = new Simulation(registry, timerProject('timer-relay-24vdc-on-delay', 10));
    sim.setState('S1', 'on', true);
    sim.advance(3000);
    expect(sim.getState('KT1', 'output')).toBe(false);
    sim.setState('KT1', 'delay', 2); // já passou de 2 s → comuta na hora
    expect(sim.getState('KT1', 'output')).toBe(true);
  });

  it('TOF: liga junto com a bobina e só desliga o tempo depois que ela cai', () => {
    const sim = new Simulation(registry, timerProject('timer-relay-24vdc-off-delay', 3));
    expect(sim.getState('KT1', 'output')).toBe(false);
    sim.setState('S1', 'on', true);
    expect(sim.getState('KT1', 'output')).toBe(true);
    sim.advance(10_000);
    expect(sim.getState('KT1', 'output')).toBe(true);
    expect(sim.getState('KT1', 'elapsed')).toBe(0);
    sim.setState('S1', 'on', false);
    expect(sim.getState('KT1', 'output')).toBe(true);
    sim.advance(2999);
    expect(sim.getState('KT1', 'output')).toBe(true);
    expect(sim.getState('KT1', 'elapsed')).toBe(2999);
    sim.advance(1);
    expect(sim.getState('KT1', 'output')).toBe(false);
    expect(sim.getState('H1', 'lit')).toBe(false);
  });

  it('TOF: religar durante a contagem cancela o desligamento', () => {
    const sim = new Simulation(registry, timerProject('timer-relay-24vdc-off-delay', 3));
    sim.setState('S1', 'on', true);
    sim.setState('S1', 'on', false);
    sim.advance(2000);
    sim.setState('S1', 'on', true);
    sim.advance(1);
    sim.setState('S1', 'on', false);
    sim.advance(2999);
    expect(sim.getState('KT1', 'output')).toBe(true);
    sim.advance(1);
    expect(sim.getState('KT1', 'output')).toBe(false);
  });

  it('vários advance fracionados dão os mesmos eventos que um único advance', () => {
    const run = (steps: number[]) => {
      const sim = new Simulation(registry, timerProject('timer-relay-24vdc-on-delay', 1.5));
      const events: string[] = [];
      sim.onChange((c: StateChange) => {
        if (c.state !== 'elapsed') events.push(`${c.component}.${c.state}=${c.value}`);
      });
      sim.setState('S1', 'on', true);
      for (const s of steps) sim.advance(s);
      const snap = sim.snapshot();
      return { events, snap };
    };
    const one = run([4000]);
    const many = run(Array.from({ length: 400 }, () => 10));
    const odd = run([0.1, 0.2, 333.3, 1166.4, 0, 2500]);
    expect(many.events).toEqual(one.events);
    expect(odd.events).toEqual(one.events);
    expect(many.snap).toEqual(one.snap);
    expect(odd.snap).toEqual(one.snap);
    expect(one.events).toContain('KT1.output=true');
  });

  it('determinismo: mesma sequência de entradas → mesma sequência de eventos', () => {
    const run = () => {
      const sim = new Simulation(registry, timerProject('timer-relay-24vdc-off-delay', 0.5));
      const events: string[] = [];
      sim.onChange((c) => events.push(`${sim.time}:${c.component}.${c.state}=${c.value}`));
      for (let i = 0; i < 6; i++) {
        sim.setState('S1', 'on', i % 2 === 0);
        sim.advance(300 + i * 70);
      }
      return events;
    };
    expect(run()).toEqual(run());
  });

  it('pulse (TP): pulso de duração fixa na borda de subida, não redisparável', () => {
    const reg = new ComponentRegistry();
    reg.registerAll(registry.list());
    const tp: ComponentManifest = structuredClone(registry.get('timer-relay-24vdc-on-delay')) as ComponentManifest;
    tp.id = 'test-pulse-relay';
    tp.behaviors = tp.behaviors.map((b) => (b.type === 'timer' ? { ...b, mode: 'pulse' } : b));
    reg.register(tp);
    const sim = new Simulation(reg, timerProject('test-pulse-relay', 1));
    sim.setState('S1', 'on', true);
    expect(sim.getState('KT1', 'output')).toBe(true);
    sim.setState('S1', 'on', false); // cair no meio não corta o pulso
    sim.advance(500);
    sim.setState('S1', 'on', true); // nova borda durante o pulso é ignorada
    expect(sim.getState('KT1', 'output')).toBe(true);
    sim.advance(500);
    expect(sim.getState('KT1', 'output')).toBe(false);
    sim.advance(5000);
    expect(sim.getState('KT1', 'output')).toBe(false); // condição ainda ligada: não redispara
    sim.setState('S1', 'on', false);
    sim.setState('S1', 'on', true);
    expect(sim.getState('KT1', 'output')).toBe(true);
  });

  it('cycle (pisca-pisca): alterna pelo meio período enquanto energizado, começando ligado', () => {
    const sim = new Simulation(registry, timerProject('timer-relay-24vdc-flasher', 1));
    expect(sim.getState('KT1', 'output')).toBe(false);
    sim.setState('S1', 'on', true);
    expect(sim.getState('KT1', 'output')).toBe(true);
    const seen: boolean[] = [];
    for (let i = 0; i < 6; i++) {
      sim.advance(500);
      seen.push(sim.getState('KT1', 'output') as boolean);
      sim.advance(500);
      seen.push(sim.getState('KT1', 'output') as boolean);
    }
    // a cada 1 s inverte: 0,5 s ligado/1 s desligado/1,5 s desligado/2 s ligado...
    expect(seen).toEqual([true, false, false, true, true, false, false, true, true, false, false, true]);
    expect(sim.getState('KT1', 'elapsed')).toBe(0);
    sim.advance(250);
    expect(sim.getState('KT1', 'elapsed')).toBe(250);
    sim.setState('S1', 'on', false);
    expect(sim.getState('KT1', 'output')).toBe(false);
    sim.advance(3000);
    expect(sim.getState('KT1', 'output')).toBe(false);
    // determinístico: passos diferentes, mesmo resultado
    const a = new Simulation(registry, timerProject('timer-relay-24vdc-flasher', 1));
    const b = new Simulation(registry, timerProject('timer-relay-24vdc-flasher', 1));
    a.setState('S1', 'on', true);
    b.setState('S1', 'on', true);
    a.advance(7300);
    for (let i = 0; i < 73; i++) b.advance(100);
    expect(b.snapshot()).toEqual(a.snapshot());
    expect(sim.lastResult.faults).toEqual([]);
  });

  it('timer com presetMs fixo em ms', () => {
    const reg = new ComponentRegistry();
    reg.registerAll(registry.list());
    const m = structuredClone(registry.get('timer-relay-24vdc-on-delay')) as ComponentManifest;
    m.id = 'test-fixed-relay';
    m.states = m.states!.filter((s) => s.id !== 'delay');
    m.behaviors = m.behaviors.map((b) => (b.type === 'timer' ? { type: 'timer', mode: 'on-delay', inputs: ['energized'], output: 'output', presetMs: 250 } : b));
    reg.register(m);
    const sim = new Simulation(reg, { ...timerProject('test-fixed-relay'), components: timerProject('test-fixed-relay').components.map((c) => ({ ...c, states: undefined })) });
    sim.setState('S1', 'on', true);
    sim.advance(249);
    expect(sim.getState('KT1', 'output')).toBe(false);
    sim.advance(1);
    expect(sim.getState('KT1', 'output')).toBe(true);
  });
});

describe('relé térmico com disparo por tempo', () => {
  const example = (): Project => loadProjectFile(join(root, 'examples/partida-temporizada-termico.project.json'));

  it('desarma sozinho após o tempo de sobrecarga e só volta com rearme manual', () => {
    const sim = new Simulation(registry, example());
    sim.setState('S1', 'pressed', true);
    sim.setState('S1', 'pressed', false);
    expect(sim.getState('KM1', 'energized')).toBe(true);
    expect(sim.getState('M1', 'running')).toBe(true);
    sim.setState('FR1', 'overload', true);
    sim.advance(9999);
    expect(sim.getState('FR1', 'tripped')).toBe(false);
    expect(sim.getState('FR1', 'overloadElapsed')).toBe(9999);
    sim.advance(1);
    expect(sim.getState('FR1', 'tripped')).toBe(true);
    expect(sim.getState('KM1', 'energized')).toBe(false); // 95-96 abriu o selo
    expect(sim.getState('M1', 'running')).toBe(false);
    expect(sim.getState('H2', 'lit')).toBe(true); // 97-98 sinaliza a falha
    // sobrecarga resolvida, mas o relé continua desarmado até o rearme
    sim.setState('FR1', 'overload', false);
    sim.advance(60_000);
    expect(sim.getState('FR1', 'tripped')).toBe(true);
    sim.setState('FR1', 'tripped', false);
    expect(sim.getState('H2', 'lit')).toBe(false);
    expect(sim.lastResult.faults).toEqual([]);
  });

  it('rearmar com a sobrecarga ainda presente volta a contar e desarma de novo', () => {
    const sim = new Simulation(registry, example());
    sim.setState('FR1', 'tripDelay', 2);
    sim.setState('FR1', 'overload', true);
    sim.advance(2000);
    expect(sim.getState('FR1', 'tripped')).toBe(true);
    sim.setState('FR1', 'tripped', false);
    expect(sim.getState('FR1', 'tripped')).toBe(false);
    sim.advance(1999);
    expect(sim.getState('FR1', 'tripped')).toBe(false);
    sim.advance(1);
    expect(sim.getState('FR1', 'tripped')).toBe(true);
  });

  it('sobrecarga que some antes do tempo não desarma', () => {
    const sim = new Simulation(registry, example());
    sim.setState('FR1', 'overload', true);
    sim.advance(9000);
    sim.setState('FR1', 'overload', false);
    sim.advance(60_000);
    expect(sim.getState('FR1', 'tripped')).toBe(false);
  });

  it('TRIP manual continua funcionando como antes', () => {
    const sim = new Simulation(registry, example());
    sim.setState('FR1', 'tripped', true);
    expect(sim.getState('H2', 'lit')).toBe(true);
  });

  it('partida: KT1 (TON) liga a lâmpada de "em regime" depois do tempo', () => {
    const sim = new Simulation(registry, example());
    sim.setState('S1', 'pressed', true);
    sim.setState('S1', 'pressed', false);
    expect(sim.getState('H1', 'lit')).toBe(false);
    sim.advance(5000);
    expect(sim.getState('H1', 'lit')).toBe(true);
    sim.setState('S0', 'pressed', true);
    expect(sim.getState('H1', 'lit')).toBe(false);
  });
});

describe('validação do behavior timer', () => {
  const base = (): ComponentManifest => structuredClone(registry.get('timer-relay-24vdc-on-delay')) as ComponentManifest;
  const withTimer = (patch: Record<string, unknown>) => {
    const m = base();
    m.behaviors = m.behaviors.map((b) => (b.type === 'timer' ? ({ ...b, ...patch } as typeof b) : b));
    return validateManifest(m);
  };

  it('manifestos de temporizador são válidos', () => {
    expect(validateManifest(base())).toEqual([]);
    expect(validateManifest(registry.get('thermal-overload-relay'))).toEqual([]);
  });

  it('recusa preset ausente ou duplo, entrada inexistente e saída com control', () => {
    expect(withTimer({ presetState: undefined }).join()).toMatch(/presetMs ou presetState/);
    expect(withTimer({ presetMs: 100 }).join()).toMatch(/presetMs ou presetState/);
    expect(withTimer({ inputs: ['nada'] }).join()).toMatch(/"nada" não existe/);
    expect(withTimer({ output: 'energized' }).join()).toMatch(/mais de uma carga/);
    expect(withTimer({ inputs: ['output'] }).join()).toMatch(/não pode ser também entrada/);
    expect(withTimer({ elapsed: 'delay' }).join()).toMatch(/não pode ter control/);
    expect(withTimer({ latch: true }).join()).toMatch(/control toggle/);
    expect(withTimer({ mode: 'pulse', latch: true }).join()).toMatch(/latch só vale/);
    expect(withTimer({ mode: 'cyclic' }).length).toBeGreaterThan(0);
  });
});
