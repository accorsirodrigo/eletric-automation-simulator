/**
 * Gera o validador do manifesto como código estático (sem `new Function` em tempo de execução),
 * para funcionar em páginas com CSP restrita. Rodado por `npm run validate:components`.
 */
import { writeFileSync } from 'node:fs';
import AjvModule from 'ajv';
import standaloneModule from 'ajv/dist/standalone';
import { componentManifestSchema } from '../packages/core/src/schema';

type AnyFn = (...a: unknown[]) => unknown;
const Ajv = ((AjvModule as unknown as { default?: unknown }).default ?? AjvModule) as unknown as new (o: object) => { compile(s: object): AnyFn };
const standalone = ((standaloneModule as unknown as { default?: unknown }).default ?? standaloneModule) as unknown as (a: unknown, v: unknown) => string;

export function generateValidator(): string {
  const ajv = new Ajv({ allErrors: true, strict: false, code: { source: true, esm: true } });
  let code = standalone(ajv, ajv.compile(componentManifestSchema));
  // runtime do ajv em CommonJS → função equivalente embutida (conta code points, como o ajv)
  code = code.replace(
    /const (\w+) = require\("ajv\/dist\/runtime\/ucs2length"\)\.default;/,
    'const $1 = (s) => { let n = 0; for (const _ of s) n++; return n; };',
  );
  if (/require\(/.test(code)) throw new Error('validador gerado ainda contém require()');
  return `// GERADO por scripts/gen-validator.ts a partir de packages/core/src/schema.ts — não editar.\n// @ts-nocheck\n/* eslint-disable */\n${code}\n`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  writeFileSync('packages/core/src/generated/manifest-validator.js', generateValidator());
  console.log('✓ packages/core/src/generated/manifest-validator.js');
}
