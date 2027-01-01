// Leitura e gravação de tudo de uma vez: backup, restauração e migração.
import { montarBackup, planoDeRestauracao, validarBackup } from '../core/backup.js';

/** Coleções de caminho fixo. "sessoes" guarda um documento por mês; as sessões ficam em sessoes/<mês>/itens. */
export const COLECOES_FIXAS = ['config', 'editais', 'disciplinas', 'temas', 'agenda', 'sessoes'];
export const colecaoDoMes = (mes) => `sessoes/${mes}/itens`;

export async function lerTudo(adaptador) {
  const colecoes = {};
  const ler = async (caminho) => {
    const { docs, confirmado } = await adaptador.lerColecao(caminho);
    // Uma leitura não confirmada pode estar incompleta: melhor falhar do que gerar um backup parcial.
    if (!confirmado) throw new Error('Não foi possível confirmar os dados no servidor. Verifique a conexão e tente de novo.');
    if (Object.keys(docs).length) colecoes[caminho] = docs;
  };
  for (const caminho of COLECOES_FIXAS) await ler(caminho);
  for (const mes of Object.keys(colecoes.sessoes || {}).sort()) await ler(colecaoDoMes(mes));
  return colecoes;
}

export async function exportarBackup(adaptador, opcoes = {}) {
  const colecoes = await lerTudo(adaptador);
  // O cronômetro em andamento é estado do aparelho em uso, mas faz parte dos dados: vai junto.
  return montarBackup(colecoes, { ...opcoes, esquema: colecoes.config?.meta?.esquema ?? opcoes.esquema });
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
