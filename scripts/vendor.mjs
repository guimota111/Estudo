// Copia para dentro da página as bibliotecas de terceiros (arquivos prontos, sem dependências):
// ts-fsrs (repetição espaçada) e pdf.js (leitura do texto de PDFs, com o worker como arquivo próprio).
import { readFileSync, writeFileSync } from 'node:fs';

function copiar(pacote, origem, destino, licenca) {
  const versao = JSON.parse(readFileSync(`node_modules/${pacote}/package.json`, 'utf8')).version;
  const fonte = readFileSync(`node_modules/${pacote}/${origem}`, 'utf8').replace(/\n\/\/# sourceMappingURL=.*\s*$/, '\n');
  writeFileSync(destino, `// ${pacote} ${versao} (${licenca}) — cópia de node_modules/${pacote}/${origem}. Gerado por scripts/vendor.mjs.\n${fonte}`);
  console.log(`${pacote} ${versao} → ${destino}`);
}

copiar('ts-fsrs', 'dist/index.mjs', 'app/js/vendor/ts-fsrs.js', 'MIT');
copiar('pdfjs-dist', 'build/pdf.min.mjs', 'app/js/vendor/pdf.min.js', 'Apache-2.0');
copiar('pdfjs-dist', 'build/pdf.worker.min.mjs', 'app/js/vendor/pdf.worker.min.js', 'Apache-2.0');
