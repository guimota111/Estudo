// Leitura e gravação de tudo de uma vez: backup, restauração e migração.
import { montarBackup, planoDeRestauracao, validarBackup } from '../core/backup.js';

/**
 * Coleções de caminho fixo. Três delas são índices de subcoleções, para nenhuma coleção crescer sem limite:
 * - sessoes/<mês>/itens: uma sessão por documento;
 * - tentativas/<mês>/dias: um documento por dia, com as tentativas do dia;
 * - cadernos/<caderno>/questoes: uma questão por documento (um caderno por prova importada, por exemplo).
 */
export const COLECOES_FIXAS = ['config', 'editais', 'disciplinas', 'temas', 'agenda', 'sessoes', 'tentativas', 'cadernos', 'materiais', 'simulados', 'discursivas'];
export const SUBCOLECOES = { sessoes: 'itens', tentativas: 'dias', cadernos: 'questoes' };
export const colecaoDoMes = (mes) => `sessoes/${mes}/itens`;
export const colecaoDeTentativas = (mes) => `tentativas/${mes}/dias`;
export const colecaoDeQuestoes = (cadernoId) => `cadernos/${cadernoId}/questoes`;

export async function lerTudo(adaptador) {
  const colecoes = {};
  const ler = async (caminho) => {
    const { docs, confirmado } = await adaptador.lerColecao(caminho);
    // Uma leitura não confirmada pode estar incompleta: melhor falhar do que gerar um backup parcial.
    if (!confirmado) throw new Error('Não foi possível confirmar os dados no servidor. Verifique a conexão e tente de novo.');
    if (Object.keys(docs).length) colecoes[caminho] = docs;
  };
  for (const caminho of COLECOES_FIXAS) await ler(caminho);
  for (const [indice, sub] of Object.entries(SUBCOLECOES)) {
    for (const id of Object.keys(colecoes[indice] || {}).sort()) await ler(`${indice}/${id}/${sub}`);
  }
  return colecoes;
}

export async function exportarBackup(adaptador, opcoes = {}) {
  const colecoes = await lerTudo(adaptador);
  // O cronômetro em andamento é estado do aparelho em uso, mas faz parte dos dados: vai junto.
  // Arquivos guardados em assets (texto original das provas): o backup leva só a lista de ids.
  const arquivos = [];
  for (const c of Object.values(colecoes.cadernos || {})) {
    for (const campo of ['provaAssetId', 'gabaritoAssetId']) if (c[campo]) arquivos.push({ id: c[campo], de: `cadernos/${c.id}`, campo });
  }
  for (const m of Object.values(colecoes.materiais || {})) {
    for (const campo of ['originalAssetId', 'textoAssetId']) if (m[campo]) arquivos.push({ id: m[campo], de: `materiais/${m.id}`, campo });
  }
  return montarBackup(colecoes, { ...opcoes, arquivos, esquema: colecoes.config?.meta?.esquema ?? opcoes.esquema });
}

/** Deixa o banco igual ao backup. Devolve quantos documentos gravou e apagou. */
export async function restaurarBackup(adaptador, backup, { aoProgredir = null } = {}) {
  const v = validarBackup(backup);
  if (!v.ok) throw new Error(v.erros.join(' '));
  const atual = await lerTudo(adaptador);
  const { gravar, apagar } = planoDeRestauracao(atual, backup.colecoes);
  const total = gravar.length + apagar.length;
  let feito = 0;
  for (const g of gravar) {
    await adaptador.gravar(g.colecao, g.id, g.doc);
    if (aoProgredir) aoProgredir(++feito, total);
  }
  for (const a of apagar) {
    await adaptador.apagar(a.colecao, a.id);
    if (aoProgredir) aoProgredir(++feito, total);
  }
  return { gravados: gravar.length, apagados: apagar.length };
}
