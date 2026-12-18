/**
 * Plugin do Vite (sem dependência) que gera dist/sw.js no fim do build: lista todos os arquivos
 * do dist (assets com hash, index.html e public/) como pré-cache e usa o hash deles como versão.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { Plugin, ResolvedConfig } from 'vite';

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

export function serviceWorker(templatePath: string): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'quadrolab-service-worker',
    apply: 'build',
    configResolved(c) {
      config = c;
    },
    closeBundle() {
      const outDir = config.build.outDir;
      const files = walk(outDir)
        .map((f) => relative(outDir, f).split(sep).join('/'))
        .filter((f) => f !== 'sw.js' && !f.endsWith('.map'))
        .sort();
      const hash = createHash('sha256');
      for (const f of files) hash.update(f).update(readFileSync(join(outDir, f)));
      const template = readFileSync(templatePath, 'utf8');
      hash.update(template);
      const version = hash.digest('hex').slice(0, 12);
      // './' é a navegação; index.html é servido para ela
      const precache = ['./', ...files];
      const sw = template.replace('__QUADROLAB_VERSION__', version).replace('__QUADROLAB_PRECACHE__', JSON.stringify(precache, null, 1));
      writeFileSync(join(outDir, 'sw.js'), sw);
      config.logger.info(`sw.js: ${files.length} arquivos no pré-cache (versão ${version})`);
    },
  };
}
