import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PROJECT_FORMAT_VERSION, validateManifest, validateProject, type ComponentManifest, type McuBehavior } from '@quadrolab/core';
import { createRegistryFromDir } from '@quadrolab/core/node';

const dir = fileURLToPath(new URL('../../../components', import.meta.url));
const uno = JSON.parse(readFileSync(`${dir}/arduino-uno/manifest.json`, 'utf8')) as ComponentManifest;
const clone = () => JSON.parse(JSON.stringify(uno)) as ComponentManifest;
const mcu = (m: ComponentManifest) => m.behaviors.find((b): b is McuBehavior => b.type === 'mcu')!;

describe('behavior mcu (Arduino Uno)', () => {
  it('manifesto do Uno é válido, com 20 pinos e 6 canais de ADC', () => {
    expect(validateManifest(uno)).toEqual([]);
    expect(mcu(uno).pins).toHaveLength(20);
    expect(mcu(uno).pins.filter((p) => p.adc !== undefined)).toHaveLength(6);
  });

  it('recusa pino repetido no chip, ADC repetido, reset sem momentary e borne de alimentação como pino', () => {
    const a = clone();
    mcu(a).pins[1]!.bit = 0;
    expect(validateManifest(a).join()).toMatch(/mesmo pino do chip/);
    const b = clone();
    mcu(b).pins.find((p) => p.terminal === 'A1')!.adc = 0;
    expect(validateManifest(b).join()).toMatch(/ADC repetido/);
    const c = clone();
    c.states!.find((s) => s.id === 'reset')!.control = { kind: 'toggle' };
    expect(validateManifest(c).join()).toMatch(/momentary/);
    const d = clone();
    mcu(d).pins[0]!.terminal = '5V';
    expect(validateManifest(d).join()).toMatch(/alimentação não pode ser pino/);
  });

  it('firmware só em microcontrolador', () => {
    const registry = createRegistryFromDir(dir);
    const firmware = { format: 'ihex' as const, name: 'x.hex', hex: ':00000001FF' };
    const project = {
      formatVersion: PROJECT_FORMAT_VERSION,
      name: 't',
      components: [
        { id: 'U1', type: 'arduino-uno', firmware },
        { id: 'K1', type: 'relay-module-5v-1ch', firmware },
      ],
      wires: [],
    };
    const issues = validateProject(project as never, registry);
    expect(issues.join()).toMatch(/K1.*não é um microcontrolador/);
    expect(issues.join()).not.toMatch(/U1/);
  });
});
