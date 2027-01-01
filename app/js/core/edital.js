// Árvore do edital: disciplina > tema > subtema.
import { ESTADOS } from './estados.js';

const porOrdem = (a, b) => (a.ordem ?? 0) - (b.ordem ?? 0) || String(a.id).localeCompare(String(b.id));

/** Monta a árvore de um edital a partir das listas planas. */
export function montarArvore(disciplinas, temas, { editalId = null, incluirArquivados = false } = {}) {
  const vale = (x) => (incluirArquivados || !x.arquivado) && (!editalId || x.editalId === editalId);
  const filhos = new Map();
  for (const t of temas.filter(vale)) {
    const k = t.paiId || `disc:${t.disciplinaId}`;
    filhos.set(k, [...(filhos.get(k) || []), t]);
  }
  return disciplinas.filter(vale).sort(porOrdem).map((d) => ({
    ...d,
    temas: (filhos.get(`disc:${d.id}`) || []).sort(porOrdem).map((t) => ({
      ...t,
      subtemas: (filhos.get(t.id) || []).sort(porOrdem),
    })),
  }));
}

/** Posição de cada tema na ordem do edital (Map id → índice). */
export function ordemGlobal(temas, disciplinas) {
  const mapa = new Map();
  let i = 0;
  for (const d of montarArvore(disciplinas || [], temas || [], { incluirArquivados: true })) {
    for (const t of d.temas) {
      mapa.set(t.id, i++);
      for (const s of t.subtemas) mapa.set(s.id, i++);
    }
  }
  return mapa;
}

/** Contagem de folhas por estado. */
export function contarEstados(folhas) {
  const c = Object.fromEntries(ESTADOS.map((e) => [e, 0]));
  for (const t of folhas) c[t.estado || 'nao_visto'] += 1;
  return { ...c, total: folhas.length };
}

/** Folhas de um nó da árvore (tema com subtemas → os subtemas; senão, o próprio tema). */
export function folhasDoTema(tema) {
  return tema.subtemas && tema.subtemas.length ? tema.subtemas : [tema];
}

export function folhasDaDisciplina(disc) {
  return disc.temas.flatMap(folhasDoTema);
}

/** Caminho legível: "Medicina Legal › 4 Asfixiologia forense › Enforcamento". */
export function caminhoDoTema(tema, temaPorId, discPorId, { comDisciplina = true } = {}) {
  const partes = [];
  const pai = tema.paiId ? temaPorId.get(tema.paiId) : null;
  if (comDisciplina) partes.push(discPorId.get(tema.disciplinaId)?.nome || '');
  if (pai) partes.push(pai.titulo);
  partes.push(tema.titulo);
  return partes.filter(Boolean).join(' › ');
}

/** Valida um edital em JSON (formato de seed/edital-2014.json) e devolve os documentos a gravar. */
export function documentosDoEdital(json) {
  const erros = [];
  if (!json || typeof json !== 'object') return { erros: ['Arquivo inválido.'], docs: null };
  if (!json.edital?.id || !json.edital?.nome) erros.push('Falta edital.id ou edital.nome.');
  const ids = new Set();
  const docs = { editais: [], disciplinas: [], temas: [] };
  const novoId = (id, onde) => {
    if (!id || !/^[A-Za-z0-9_.~:@+-]+$/.test(id)) erros.push(`Id inválido em ${onde}: ${id}`);
    if (ids.has(id)) erros.push(`Id repetido: ${id}`);
    ids.add(id);
  };
  if (json.edital) docs.editais.push({ ...json.edital });
  (json.disciplinas || []).forEach((d, i) => {
    novoId(d.id, 'disciplina');
    if (!['gerais', 'especificos'].includes(d.grupo)) erros.push(`Grupo inválido em ${d.id}`);
    docs.disciplinas.push({
      id: d.id, editalId: json.edital?.id, nome: d.nome, grupo: d.grupo, ordem: i,
      peso: null, autoavaliacao: null, conferir: d.conferir || null, arquivado: false,
    });
    (d.temas || []).forEach((t, j) => {
      novoId(t.id, 'tema');
      docs.temas.push(temaNovo({ id: t.id, editalId: json.edital?.id, disciplinaId: d.id, paiId: null, codigo: t.codigo, titulo: t.titulo, ordem: j, conferir: t.conferir }));
      (t.subtemas || []).forEach((s, k) => {
        novoId(s.id, 'subtema');
        docs.temas.push(temaNovo({ id: s.id, editalId: json.edital?.id, disciplinaId: d.id, paiId: t.id, codigo: s.codigo, titulo: s.titulo, ordem: k, conferir: s.conferir }));
      });
    });
  });
  if (!docs.disciplinas.length) erros.push('Nenhuma disciplina.');
  return { erros, docs: erros.length ? null : docs };
}

export function temaNovo({ id, editalId, disciplinaId, paiId = null, codigo = '', titulo, ordem = 0, conferir = null }) {
  return {
    id, editalId, disciplinaId, paiId, codigo: codigo || '', titulo, ordem,
    conferir: conferir || null, arquivado: false,
    estado: 'nao_visto', estadoManual: false, estadoEm: null,
    historico: [], revisoes: [], cartao: null, venceEm: null, intervaloDias: null,
  };
}
