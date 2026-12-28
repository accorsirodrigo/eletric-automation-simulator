/**
 * JSON Schema (draft-07) do manifesto de componente.
 * Validação estrutural; validação semântica (refs entre terminais/estados) fica em registry.ts.
 */
const idPattern = '^[a-z0-9][a-z0-9-]*$';

const pairOfTerminals = {
  type: 'array',
  items: { type: 'string', minLength: 1 },
  minItems: 2,
  maxItems: 2,
} as const;

const tripleOfTerminals = {
  type: 'array',
  items: { type: 'string', minLength: 1 },
  minItems: 3,
  maxItems: 3,
} as const;

const digitalIo = {
  type: 'object',
  additionalProperties: false,
  required: ['terminal', 'address'],
  properties: {
    terminal: { type: 'string' },
    address: { type: 'string', pattern: '^[IQ]\\d+$' },
  },
} as const;

const analogPoint = (pattern: string) =>
  ({
    type: 'object',
    additionalProperties: false,
    required: ['terminal', 'address', 'signal', 'min', 'max', 'unit'],
    properties: {
      terminal: { type: 'string' },
      address: { type: 'string', pattern },
      signal: { enum: ['voltage', 'current'] },
      min: { type: 'number' },
      max: { type: 'number' },
      unit: { type: 'string' },
    },
  }) as const;
const analogIn = analogPoint('^AI\\d+$');
const analogOut = analogPoint('^AQ\\d+$');

export const componentManifestSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  $id: 'https://quadrolab.dev/schemas/component-manifest.v1.json',
  title: 'QuadroLab component manifest v1',
  type: 'object',
  additionalProperties: false,
  required: ['schemaVersion', 'id', 'name', 'version', 'category', 'prefix', 'terminals', 'behaviors'],
  properties: {
    $schema: { type: 'string' },
    schemaVersion: { const: 1 },
    id: { type: 'string', pattern: idPattern },
    name: { type: 'string', minLength: 1 },
    version: { type: 'string', pattern: '^\\d+\\.\\d+\\.\\d+(-[0-9A-Za-z.-]+)?$' },
    category: { type: 'string', minLength: 1 },
    prefix: { type: 'string', pattern: '^[A-Z]{1,3}$' },
    description: { type: 'string' },
    documentation: { type: 'string' },
    terminals: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id'],
        properties: {
          id: { type: 'string', minLength: 1 },
          label: { type: 'string' },
          role: { enum: ['power', 'coil', 'contact', 'load', 'passthrough', 'signal'] },
          description: { type: 'string' },
          position: {
            type: 'object',
            additionalProperties: false,
            required: ['x', 'y'],
            properties: { x: { type: 'number' }, y: { type: 'number' } },
          },
        },
      },
    },
    states: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'type', 'default'],
        properties: {
          id: { type: 'string', pattern: '^[a-zA-Z][a-zA-Z0-9_]*$' },
          type: { enum: ['boolean', 'number'] },
          default: { type: ['boolean', 'number'] },
          label: { type: 'string' },
          control: {
            type: 'object',
            additionalProperties: false,
            required: ['kind'],
            properties: {
              kind: { enum: ['momentary', 'toggle', 'selector', 'slider'] },
              options: {
                type: 'array',
                minItems: 2,
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['value', 'label'],
                  properties: { value: { type: 'number' }, label: { type: 'string' } },
                },
              },
              min: { type: 'number' },
              max: { type: 'number' },
              step: { type: 'number' },
              unit: { type: 'string' },
              text: { type: 'string', maxLength: 24 },
            },
          },
        },
      },
    },
    behaviors: {
      type: 'array',
      minItems: 1,
      items: {
        oneOf: [
          {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'positive', 'negative', 'voltage', 'kind'],
            properties: {
              type: { const: 'power-source' },
              positive: { type: 'string' },
              negative: { type: 'string' },
              voltage: { type: 'number', exclusiveMinimum: 0 },
              kind: { enum: ['dc', 'ac'] },
              maxCurrentMa: { type: 'number', exclusiveMinimum: 0 },
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'phases', 'voltage'],
            properties: {
              type: { const: 'three-phase-source' },
              phases: tripleOfTerminals,
              voltage: { type: 'number', exclusiveMinimum: 0 },
              frequency: { type: 'number', exclusiveMinimum: 0 },
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'terminals', 'state'],
            properties: {
              type: { const: 'load' },
              terminals: pairOfTerminals,
              state: { type: 'string' },
              ratedVoltage: { type: 'number', exclusiveMinimum: 0 },
              polarized: { type: 'boolean' },
              currentMa: { type: 'number', exclusiveMinimum: 0 },
              currentState: { type: 'string' },
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'paths', 'state'],
            properties: {
              type: { const: 'current-sensor' },
              paths: { type: 'array', items: pairOfTerminals, minItems: 1 },
              state: { type: 'string' },
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'terminal', 'activeState'],
            properties: {
              type: { const: 'flow-source' },
              terminal: { type: 'string' },
              activeState: { type: 'string' },
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'terminal', 'state'],
            properties: {
              type: { const: 'flow-sink' },
              terminal: { type: 'string' },
              state: { type: 'string' },
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'terminals', 'state'],
            properties: {
              type: { const: 'three-phase-load' },
              terminals: tripleOfTerminals,
              state: { type: 'string' },
              reverseState: { type: 'string' },
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'terminals', 'normallyClosed', 'controlledBy'],
            properties: {
              type: { const: 'contact' },
              terminals: pairOfTerminals,
              normallyClosed: { type: 'boolean' },
              controlledBy: { type: 'string' },
              activeWhen: { type: 'number' },
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'signal', 'terminals', 'state'],
            properties: {
              type: { const: 'analog-source' },
              signal: { enum: ['voltage', 'current'] },
              terminals: pairOfTerminals,
              state: { type: 'string' },
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: [
              'type', 'supply', 'poweredState', 'runState', 'digitalInputs', 'digitalOutputs', 'memoryBits', 'timers', 'scanTimeMs', 'languages',
            ],
            properties: {
              type: { const: 'plc-runtime' },
              supply: {
                type: 'object',
                additionalProperties: false,
                required: ['positive', 'negative', 'voltage'],
                properties: { positive: { type: 'string' }, negative: { type: 'string' }, voltage: { type: 'number', exclusiveMinimum: 0 } },
              },
              poweredState: { type: 'string' },
              runState: { type: 'string' },
              digitalInputs: { type: 'array', items: digitalIo },
              digitalOutputs: { type: 'array', items: digitalIo },
              analogInputs: { type: 'array', items: analogIn },
              analogOutputs: { type: 'array', items: analogOut },
              expansion: {
                type: 'object',
                additionalProperties: false,
                required: ['maxModules'],
                properties: { maxModules: { type: 'integer', minimum: 1, maximum: 32 } },
              },
              inputVoltage: { type: 'number', exclusiveMinimum: 0 },
              outputMaxCurrentMa: { type: 'number', exclusiveMinimum: 0 },
              memoryBits: { type: 'integer', minimum: 0, maximum: 1024 },
              memoryWords: { type: 'integer', minimum: 0, maximum: 1024 },
              memoryReals: { type: 'integer', minimum: 0, maximum: 1024 },
              modbus: {
                type: 'object',
                additionalProperties: false,
                required: ['inputs', 'outputs', 'memory', 'words', 'analogRaw', 'analogFloat', 'timerElapsed', 'analogRawFullScale'],
                properties: {
                  inputs: { type: 'integer', minimum: 0, maximum: 65535 },
                  outputs: { type: 'integer', minimum: 0, maximum: 65535 },
                  memory: { type: 'integer', minimum: 0, maximum: 65535 },
                  words: { type: 'integer', minimum: 0, maximum: 65535 },
                  analogRaw: { type: 'integer', minimum: 0, maximum: 65535 },
                  analogFloat: { type: 'integer', minimum: 0, maximum: 65535 },
                  timerElapsed: { type: 'integer', minimum: 0, maximum: 65535 },
                  analogRawFullScale: { type: 'integer', minimum: 1, maximum: 32000 },
                  analogOutFloat: { type: 'integer', minimum: 0, maximum: 65535 },
                  counterValue: { type: 'integer', minimum: 0, maximum: 65535 },
                  pidFloat: { type: 'integer', minimum: 0, maximum: 65535 },
                  reals: { type: 'integer', minimum: 0, maximum: 65535 },
                },
              },
              timers: { type: 'integer', minimum: 0, maximum: 256 },
              counters: { type: 'integer', minimum: 0, maximum: 256 },
              pidLoops: { type: 'integer', minimum: 0, maximum: 32 },
              scanTimeMs: { type: 'integer', minimum: 1, maximum: 1000 },
              languages: { type: 'array', minItems: 1, items: { enum: ['ladder', 'st'] } },
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'chip', 'clockHz', 'supply', 'poweredState', 'pins'],
            properties: {
              type: { const: 'mcu' },
              chip: { enum: ['atmega328p'] },
              clockHz: { type: 'number', exclusiveMinimum: 0, maximum: 100000000 },
              supply: {
                type: 'object',
                additionalProperties: false,
                required: ['positive', 'negative', 'voltage'],
                properties: { positive: { type: 'string' }, negative: { type: 'string' }, voltage: { type: 'number', exclusiveMinimum: 0 } },
              },
              poweredState: { type: 'string' },
              resetState: { type: 'string' },
              pinMaxCurrentMa: { type: 'number', exclusiveMinimum: 0 },
              pins: {
                type: 'array',
                minItems: 1,
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['terminal', 'port', 'bit'],
                  properties: {
                    terminal: { type: 'string' },
                    port: { enum: ['B', 'C', 'D'] },
                    bit: { type: 'integer', minimum: 0, maximum: 7 },
                    adc: { type: 'integer', minimum: 0, maximum: 7 },
                    levelState: { type: 'string' },
                  },
                },
              },
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'poweredState'],
            properties: {
              type: { const: 'plc-expansion' },
              poweredState: { type: 'string' },
              outputSupply: { type: 'string' },
              analogCommon: { type: 'string' },
              inputVoltage: { type: 'number', exclusiveMinimum: 0 },
              outputMaxCurrentMa: { type: 'number', exclusiveMinimum: 0 },
              digitalInputs: { type: 'array', items: digitalIo },
              digitalOutputs: { type: 'array', items: digitalIo },
              analogInputs: { type: 'array', items: analogIn },
              analogOutputs: { type: 'array', items: analogOut },
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'signal', 'terminals', 'state', 'min', 'max', 'unit'],
            properties: {
              type: { const: 'analog-meter' },
              signal: { enum: ['voltage', 'current'] },
              terminals: pairOfTerminals,
              state: { type: 'string' },
              min: { type: 'number' },
              max: { type: 'number' },
              unit: { type: 'string' },
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'mode', 'inputs', 'output'],
            properties: {
              type: { const: 'timer' },
              mode: { enum: ['on-delay', 'off-delay', 'pulse', 'cycle'] },
              inputs: { type: 'array', minItems: 1, items: { type: 'string', minLength: 1 } },
              output: { type: 'string' },
              presetMs: { type: 'number', minimum: 0 },
              presetState: { type: 'string' },
              presetUnit: { enum: ['ms', 's', 'min'] },
              elapsed: { type: 'string' },
              latch: { type: 'boolean' },
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'model', 'state', 'min', 'max', 'unit', 'inputs'],
            properties: {
              type: { const: 'process' },
              model: { enum: ['integrator', 'first-order'] },
              state: { type: 'string' },
              min: { type: 'number' },
              max: { type: 'number' },
              unit: { type: 'string' },
              label: { type: 'string' },
              adjustable: { type: 'boolean' },
              timeConstantS: { type: 'number', exclusiveMinimum: 0 },
              base: { type: 'number' },
              inputs: {
                type: 'array',
                minItems: 1,
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['gain'],
                  properties: {
                    state: { type: 'string' },
                    min: { type: 'number' },
                    max: { type: 'number' },
                    gain: { type: 'number' },
                    label: { type: 'string' },
                  },
                },
              },
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'signal', 'terminals', 'state', 'rangeMin', 'rangeMax', 'outMin', 'outMax'],
            properties: {
              type: { const: 'analog-transmitter' },
              signal: { enum: ['voltage', 'current'] },
              terminals: pairOfTerminals,
              state: { type: 'string' },
              rangeMin: { type: 'number' },
              rangeMax: { type: 'number' },
              outMin: { type: 'number' },
              outMax: { type: 'number' },
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'input', 'state', 'mode', 'at'],
            properties: {
              type: { const: 'threshold' },
              input: { type: 'string' },
              state: { type: 'string' },
              mode: { enum: ['above', 'below', 'over'] },
              at: { type: ['number', 'string'] },
              hysteresis: { type: 'number', minimum: 0 },
            },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['type', 'terminals'],
            properties: {
              type: { const: 'bridge' },
              terminals: { type: 'array', items: { type: 'string' }, minItems: 2 },
            },
          },
        ],
      },
    },
    appearance: {
      type: 'object',
      additionalProperties: false,
      properties: {
        widthMm: { type: 'number', exclusiveMinimum: 0 },
        heightMm: { type: 'number', exclusiveMinimum: 0 },
        mount: { enum: ['din-rail', 'panel-door', 'free'] },
        bodyColor: { type: 'string' },
        indicatorState: { type: 'string' },
        indicatorColor: { type: 'string' },
        svg: { type: 'string' },
      },
    },
    schematic: {
      type: 'object',
      additionalProperties: false,
      properties: {
        load: { enum: ['coil', 'lamp', 'generic'] },
        actuator: { enum: ['push', 'estop', 'switch', 'selector', 'breaker', 'thermal'] },
      },
    },
  },
} as const;
