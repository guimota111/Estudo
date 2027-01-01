// Migrações de esquema. Nunca rodam sozinhas: o app pede backup e um clique antes de aplicar.
import { ESQUEMA } from './config.js';

/**
 * Cada migração: { de, para, descricao, aplicar(colecoes) → colecoes }.
 * "colecoes" é o mesmo objeto do backup: { nomeDaColecao: { id: documento } }.
 * A versão 1 é a primeira; ainda não há migrações.
 */
export const MIGRACOES = [];

export function situacaoDoEsquema(meta, atual = ESQUEMA) {
  const versao = meta?.esquema ?? null;
  if (versao == null) return { situacao: 'novo', versao: null, atual };
  if (versao === atual) return { situacao: 'ok', versao, atual };
  if (versao < atual) return { situacao: 'migrar', versao, atual };
  return { situacao: 'app_antigo', versao, atual };
}

/** Aplica em sequência as migrações de "de" até "ate". Não altera a entrada. */
export function migrar(colecoes, de, ate = ESQUEMA, lista = MIGRACOES) {
  let dados = structuredClone(colecoes);
  let versao = de;
  const aplicadas = [];
  while (versao < ate) {
    const m = lista.find((x) => x.de === versao);
    if (!m) throw new Error(`Não há migração da versão ${versao} para a ${versao + 1}.`);
    dados = m.aplicar(dados);
    aplicadas.push(m.descricao);
    versao = m.para;
  }
  return { colecoes: dados, versao, aplicadas };
}
