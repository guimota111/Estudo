// Gera um arquivo JSON por documento do edital (em seed/docs/, ignorado pelo git) e os lotes de gravação.
// Uso: node scripts/seed-docs.mjs — a gravação no banco é feita depois, por lote, e só com a aprovação do usuário.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { documentosDoEdital } from '../app/js/core/edital.js';

const { erros, docs } = documentosDoEdital(JSON.parse(readFileSync('seed/edital-2014.json', 'utf8')));
if (erros.length) { console.error(erros); process.exit(1); }
const pasta = resolve('seed/docs');
rmSync(pasta, { recursive: true, force: true });
mkdirSync(pasta, { recursive: true });
const entradas = [];
for (const [colecao, lista] of Object.entries(docs)) {
  for (const doc of lista) {
    const arquivo = `${pasta}/${String(entradas.length + 1).padStart(3, '0')}.json`;
    writeFileSync(arquivo, JSON.stringify(doc));
    entradas.push({ op: 'set', path: `${colecao}/${doc.id}`, file_path: arquivo });
  }
}
const lotes = [];
for (let i = 0; i < entradas.length; i += 50) lotes.push(entradas.slice(i, i + 50));
writeFileSync(`${pasta}/lotes.json`, JSON.stringify(lotes));
console.log(`${entradas.length} documentos em ${lotes.length} lotes`);
