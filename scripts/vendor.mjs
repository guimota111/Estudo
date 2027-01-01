// Copia a biblioteca ts-fsrs (arquivo único, sem dependências) para dentro da página.
import { readFileSync, writeFileSync } from 'node:fs';
const versao = JSON.parse(readFileSync('node_modules/ts-fsrs/package.json', 'utf8')).version;
const fonte = readFileSync('node_modules/ts-fsrs/dist/index.mjs', 'utf8')
  .replace(/\n\/\/# sourceMappingURL=.*\s*$/, '\n');
writeFileSync('app/js/vendor/ts-fsrs.js', `// ts-fsrs ${versao} (MIT) — cópia de node_modules/ts-fsrs/dist/index.mjs. Gerado por scripts/vendor.mjs.\n${fonte}`);
console.log(`ts-fsrs ${versao} copiado para app/js/vendor/ts-fsrs.js`);
