// Biblioteca (seção 6): materiais, divisão em trechos com id estável, busca no texto e duplicados.
// O texto extraído fica em assets; no banco ficam só os metadados e os temas de cada trecho.

export const TIPOS_MATERIAL = ['transcricao', 'pdf_curso', 'livro', 'lei', 'prova', 'outro'];
export const ROTULO_TIPO_MATERIAL = { transcricao: 'Transcrição', pdf_curso: 'PDF de curso', livro: 'Livro', lei: 'Lei', prova: 'Prova', outro: 'Outro' };
export const SITUACOES_MATERIAL = ['a_ler', 'lendo', 'lido', 'arquivado'];
export const ROTULO_SITUACAO_MATERIAL = { a_ler: 'A ler', lendo: 'Lendo', lido: 'Lido', arquivado: 'Arquivado' };
export const LIMITE_ARQUIVO = 32 * 1024 * 1024;
export const EXTENSOES = ['pdf', 'md', 'txt'];

export function extensaoDe(nome) {
  const m = /\.([a-z0-9]+)$/i.exec(nome || '');
  const e = m ? m[1].toLowerCase() : '';
  return e === 'markdown' ? 'md' : e;
}

/** Motivo para recusar um arquivo antes de ler, ou null se pode entrar. */
export function motivoDaRecusa({ nome, tamanho }) {
  const ext = extensaoDe(nome);
  if (!EXTENSOES.includes(ext)) return 'Formato não aceito. A biblioteca recebe .pdf, .md e .txt.';
  if (tamanho > LIMITE_ARQUIVO) return `O arquivo tem ${(tamanho / 1048576).toFixed(1)} MB e o limite é 32 MB. Divida por capítulo e envie as partes.`;
  if (tamanho === 0) return 'O arquivo está vazio.';
  return null;
}

/** SHA-256 em hexadecimal, para detectar arquivos duplicados. */
export async function hashDoArquivo(bytes) {
  const resumo = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(resumo)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function tituloDoArquivo(nome) {
  return String(nome || '').replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Sem título';
}

const ALVO = 3500; // tamanho-alvo de um trecho de texto corrido
const TETO = 6000;

function cortarPorParagrafo(texto, alvo = ALVO, teto = TETO) {
  const partes = [];
  let atual = '';
  for (const p of texto.split(/\n\s*\n/)) {
    const par = p.trim();
    if (!par) continue;
    if (atual && atual.length + par.length + 2 > alvo) { partes.push(atual); atual = ''; }
    if (par.length > teto) {
      // Parágrafo enorme (transcrição sem quebras): corta em frases.
      if (atual) { partes.push(atual); atual = ''; }
      let resto = par;
      while (resto.length > teto) {
        let corte = resto.lastIndexOf('. ', alvo);
        if (corte < alvo * 0.5) corte = resto.indexOf(' ', alvo);
        if (corte < 0) corte = alvo;
        partes.push(resto.slice(0, corte + 1).trim());
        resto = resto.slice(corte + 1).trim();
      }
      atual = resto;
    } else atual = atual ? `${atual}\n\n${par}` : par;
  }
  if (atual) partes.push(atual);
  return partes;
}

const primeiraLinha = (t) => (t.split('\n').find((l) => l.trim()) || '').trim();
const resumir = (t, n = 70) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);

/**
 * Divide um material em trechos com id estável (o texto não muda depois do envio):
 * - PDF: um trecho por página (id "<material>-p<página>");
 * - Markdown: um trecho por título (#, ##, ###); seções longas são divididas;
 * - texto: blocos de tamanho parecido, cortados em parágrafos.
 */
export function dividirEmTrechos({ materialId, formato, texto = '', paginas = null }) {
  const trechos = [];
  const novo = (sufixo, titulo, corpo, pagina = null) => {
    const limpo = corpo.trim();
    if (limpo.replace(/\s/g, '').length < 20) return;
    trechos.push({ id: `${materialId}-${sufixo}`, ordem: trechos.length, titulo: resumir(titulo), pagina, texto: limpo });
  };
  if (formato === 'pdf' && paginas) {
    for (const p of paginas) novo(`p${p.n}`, `Página ${p.n}`, p.texto, p.n);
    return trechos;
  }
  if (formato === 'md') {
    const linhas = texto.split('\n');
    const secoes = [];
    let atual = { titulo: null, linhas: [] };
    for (const l of linhas) {
      const m = /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(l);
      if (m) { secoes.push(atual); atual = { titulo: m[2].trim(), linhas: [] }; } else atual.linhas.push(l);
    }
    secoes.push(atual);
    let s = 0;
    for (const sec of secoes) {
      const corpo = sec.linhas.join('\n');
      if (!sec.titulo && corpo.trim().length < 20) continue;
      const partes = corpo.length > TETO ? cortarPorParagrafo(corpo) : [corpo];
      partes.forEach((parte, i) => {
        const titulo = sec.titulo || primeiraLinha(parte);
        novo(`s${s}`, partes.length > 1 ? `${titulo} (${i + 1} de ${partes.length})` : titulo, parte);
        s += 1;
      });
    }
    return trechos;
  }
  cortarPorParagrafo(texto).forEach((parte, i) => novo(`s${i}`, primeiraLinha(parte), parte));
  return trechos;
}

const semAcento = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * Busca no texto dos materiais carregados. Todas as palavras precisam aparecer no trecho.
 * materiais: [{ id, titulo, trechos: [{ id, titulo, pagina, texto }] }]
 */
export function buscarNoTexto(materiais, consulta, { limite = 60 } = {}) {
  const termos = semAcento(consulta).split(/\s+/).filter((t) => t.length >= 2);
  if (!termos.length) return { resultados: [], total: 0 };
  const resultados = [];
  let total = 0;
  for (const m of materiais) {
    for (const t of m.trechos || []) {
      const alvo = semAcento(t.texto);
      if (!termos.every((termo) => alvo.includes(termo))) continue;
      total += 1;
      if (resultados.length >= limite) continue;
      // semAcento preserva o comprimento na grande maioria dos casos; o recorte é só ilustrativo.
      const pos = alvo.indexOf(termos[0]);
      const inicio = Math.max(0, pos - 80);
      resultados.push({
        materialId: m.id, materialTitulo: m.titulo, trechoId: t.id, titulo: t.titulo, pagina: t.pagina,
        recorte: `${inicio > 0 ? '…' : ''}${t.texto.slice(inicio, pos + 160).replace(/\s+/g, ' ').trim()}…`,
      });
    }
  }
  return { resultados, total };
}

export function novoMaterial(campos, agora) {
  return {
    id: campos.id,
    titulo: campos.titulo,
    tipo: campos.tipo || 'outro',
    temas: campos.temas || [],
    fonte: campos.fonte || '',
    data: campos.data || null, // data do material (AAAA-MM-DD), informada pelo usuário
    situacao: campos.situacao || 'a_ler',
    formato: campos.formato,
    nomeArquivo: campos.nomeArquivo || '',
    tamanho: campos.tamanho || 0,
    hash: campos.hash || null,
    paginas: campos.paginas ?? null,
    caracteres: campos.caracteres || 0,
    trechos: campos.trechos || 0,
    escaneado: Boolean(campos.escaneado),
    originalAssetId: campos.originalAssetId || null,
    textoAssetId: campos.textoAssetId || null,
    temasPorTrecho: {}, // trechoId → [temaIds], só os confirmados
    sugestoes: {}, // trechoId → [temaIds], sugeridos pela IA e ainda não confirmados
    criadoEm: new Date(agora).toISOString(),
  };
}

/** Temas de um trecho: os confirmados do trecho ou, na falta, os do material. */
export function temasDoTrecho(material, trechoId) {
  const proprios = material.temasPorTrecho?.[trechoId];
  return proprios && proprios.length ? proprios : (material.temas || []);
}

/** Materiais ligados a um tema (pelo material ou por algum trecho). */
export function materiaisDoTema(materiais, temaId) {
  return materiais.filter((m) => m.situacao !== 'arquivado' && ((m.temas || []).includes(temaId) || Object.values(m.temasPorTrecho || {}).some((l) => l.includes(temaId))));
}

/** Ids dos trechos de um material ligados a um tema (confirmados; se o material inteiro é do tema, todos). */
export function trechosDoTema(material, trechos, temaId) {
  const porTrecho = trechos.filter((t) => (material.temasPorTrecho?.[t.id] || []).includes(temaId));
  if (porTrecho.length) return porTrecho;
  return (material.temas || []).includes(temaId) ? trechos : [];
}
