// Backup e restauração. O backup leva todos os documentos do banco; arquivos (assets) entram só como lista.
import { ESQUEMA } from './config.js';

export const APP_ID = 'estudo-pcdf';

function ordenar(valor) {
  if (Array.isArray(valor)) return valor.map(ordenar);
  if (valor && typeof valor === 'object') {
    return Object.fromEntries(Object.keys(valor).sort().map((k) => [k, ordenar(valor[k])]));
  }
  return valor;
}

/** colecoes: { caminhoDaColecao: { id: documento } } */
export function montarBackup(colecoes, { agora = new Date(), esquema = ESQUEMA, arquivos = [] } = {}) {
  return {
    app: APP_ID,
    esquema,
    exportadoEm: new Date(agora).toISOString(),
    arquivos,
    colecoes: ordenar(colecoes),
  };
}

export function contarDocumentos(colecoes) {
  const porColecao = {};
  let total = 0;
  for (const [nome, docs] of Object.entries(colecoes || {})) {
    const n = Object.keys(docs || {}).length;
    // Subcoleções (sessões por mês, tentativas por mês, questões por caderno) somam na coleção-mãe.
    const chave = nome.split('/')[0];
    porColecao[chave] = (porColecao[chave] || 0) + n;
    total += n;
  }
  return { porColecao, total };
}

export function validarBackup(obj, esquemaAtual = ESQUEMA) {
  const erros = [];
  if (!obj || typeof obj !== 'object') return { ok: false, erros: ['O arquivo não é um backup deste app.'] };
  if (obj.app !== APP_ID) erros.push('O arquivo não é um backup deste app.');
  if (!Number.isInteger(obj.esquema)) erros.push('Backup sem versão de esquema.');
  else if (obj.esquema > esquemaAtual) erros.push(`O backup é de uma versão mais nova (${obj.esquema}) que a deste app (${esquemaAtual}).`);
  if (!obj.colecoes || typeof obj.colecoes !== 'object' || Array.isArray(obj.colecoes)) erros.push('Backup sem dados.');
  else {
    for (const [nome, docs] of Object.entries(obj.colecoes)) {
      if (nome.split('/').length % 2 !== 1) erros.push(`Caminho de coleção inválido: ${nome}`);
      if (!docs || typeof docs !== 'object' || Array.isArray(docs)) { erros.push(`Coleção inválida: ${nome}`); continue; }
      for (const [id, doc] of Object.entries(docs)) {
        if (!doc || typeof doc !== 'object' || Array.isArray(doc)) erros.push(`Documento inválido: ${nome}/${id}`);
      }
    }
  }
  if (erros.length) return { ok: false, erros };
  return { ok: true, erros: [], resumo: contarDocumentos(obj.colecoes), exportadoEm: obj.exportadoEm, esquema: obj.esquema };
}

/** O que gravar e o que apagar para o banco ficar igual ao backup. */
export function planoDeRestauracao(atual, backup) {
  const gravar = [], apagar = [];
  for (const [colecao, docs] of Object.entries(backup)) {
    for (const [id, doc] of Object.entries(docs)) {
      const existente = atual[colecao]?.[id];
      if (!existente || !iguais(existente, doc)) gravar.push({ colecao, id, doc });
    }
  }
  for (const [colecao, docs] of Object.entries(atual)) {
    for (const id of Object.keys(docs)) {
      if (!backup[colecao] || !(id in backup[colecao])) apagar.push({ colecao, id });
    }
  }
  return { gravar, apagar };
}

export function iguais(a, b) {
  return JSON.stringify(ordenar(a)) === JSON.stringify(ordenar(b));
}
