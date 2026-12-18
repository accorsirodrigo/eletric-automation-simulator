#!/bin/bash
# Espelha a pasta do PC em ~/qlab, roda o comando (padrão: npm run check) e traz de volta
# os arquivos GERADOS (validador e JSON Schema), que precisam ir no commit.
rsync -a --delete --exclude node_modules --exclude .git --exclude dist --exclude 'apps/web/dist' $HOME/mnt/web-eletric-sim/ $HOME/qlab/ || exit 1
cd $HOME/qlab || exit 1
npm run -s gen:validator >/dev/null
if [ $# -eq 0 ]; then npm run check; else "$@"; fi
rc=$?
npx tsx scripts/validate-components.ts >/dev/null 2>&1
for f in packages/core/src/generated/manifest-validator.js schemas/component-manifest.v1.json; do
  cmp -s "$f" "$HOME/mnt/web-eletric-sim/$f" || cp "$f" "$HOME/mnt/web-eletric-sim/$f"
done
exit $rc
