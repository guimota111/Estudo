// Extração de texto de PDF no navegador, com pdf.js. A biblioteca só é carregada quando um PDF é escolhido.
export const LIMITE_ARQUIVO = 32 * 1024 * 1024;

let biblioteca;
async function carregar() {
  if (!biblioteca) {
    biblioteca = await import('../vendor/pdf.min.js');
    biblioteca.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.js', import.meta.url).href;
  }
  return biblioteca;
}

/**
 * Lê um PDF e devolve o texto de cada página. "escaneado" indica PDF sem camada de texto
 * (imagem): não há o que extrair sem OCR, que fica para uma fase futura.
 */
export async function extrairTextoDoPDF(arquivo, aoProgredir = null) {
  if (arquivo.size > LIMITE_ARQUIVO) {
    throw new Error(`O arquivo tem ${(arquivo.size / 1048576).toFixed(1)} MB; o limite é 32 MB. Divida o PDF (por capítulo ou por caderno de prova) e envie as partes.`);
  }
  const pdfjs = await carregar();
  let doc;
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()), isEvalSupported: false }).promise;
  } catch (e) {
    throw new Error(e && e.name === 'PasswordException' ? 'O PDF está protegido por senha.' : 'Não foi possível abrir o PDF. O arquivo pode estar corrompido.');
  }
  const paginas = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const pagina = await doc.getPage(n);
    const conteudo = await pagina.getTextContent();
    let texto = '';
    for (const item of conteudo.items) {
      if (typeof item.str !== 'string') continue;
      texto += item.str;
      if (item.hasEOL) texto += '\n';
    }
    paginas.push({ n, texto: texto.replace(/[ \t]+\n/g, '\n').trim() });
    pagina.cleanup();
    if (aoProgredir) aoProgredir(n, doc.numPages);
  }
  await doc.destroy();
  const caracteres = paginas.reduce((s, p) => s + p.texto.replace(/\s/g, '').length, 0);
  const media = paginas.length ? caracteres / paginas.length : 0;
  return {
    paginas,
    texto: paginas.map((p) => p.texto).join('\n\n'),
    caracteres,
    escaneado: media < 80,
  };
}

/** Lê .txt, .md ou .pdf e devolve { texto, paginas, escaneado }. */
export async function lerArquivoDeTexto(arquivo, aoProgredir = null) {
  const nome = (arquivo.name || '').toLowerCase();
  if (nome.endsWith('.pdf') || arquivo.type === 'application/pdf') return extrairTextoDoPDF(arquivo, aoProgredir);
  if (/\.(txt|md|markdown)$/.test(nome) || /^text\//.test(arquivo.type || '')) {
    if (arquivo.size > LIMITE_ARQUIVO) throw new Error('O arquivo passa de 32 MB. Divida em partes menores.');
    const texto = await arquivo.text();
    return { paginas: [{ n: 1, texto }], texto, caracteres: texto.replace(/\s/g, '').length, escaneado: false };
  }
  throw new Error('Formato não aceito. Envie .pdf, .txt ou .md.');
}
