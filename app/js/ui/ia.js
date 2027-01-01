// Acesso à IA (capacidade `sample`): usa o plano Claude de quem está vendo a página, sem chave de API.
// Regras: só por clique do usuário; um erro interrompe o lote; nada é repetido automaticamente.

let cache;
export async function obterIA() {
  if (cache !== undefined) return cache;
  try {
    if (window.__IA_DE_TESTE__) cache = window.__IA_DE_TESTE__; // teste local da interface
    else cache = window.claude?.use ? await window.claude.use('sample') : null;
  } catch (e) { cache = null; }
  return cache;
}

/** Mensagem para o usuário a partir do código de erro. null = cancelado por ele (nada a dizer). */
export function mensagemDaIA(e) {
  switch (e && e.code) {
    case 'cancelled': return null;
    case 'rate_limited':
      return e.reason === 'usage_limit'
        ? 'Você atingiu o limite de uso do seu plano Claude. O que já foi feito está mantido; continue mais tarde.'
        : 'Muitos pedidos em pouco tempo. Espere um pouco e clique de novo para continuar.';
    case 'refused': return 'A IA recusou este pedido. Repetir o mesmo pedido dá o mesmo resultado; siga sem a IA ou mude o texto.';
    case 'not_granted': return 'O uso da IA não foi permitido nesta página. Sem essa permissão, os recursos de IA ficam desligados.';
    case 'sampling_disabled': case 'not_declared': case 'capability_disabled': case 'capability_removed':
      return 'A IA não está disponível nesta visualização.';
    case 'session_expired': return 'Sua sessão no Claude expirou. Entre de novo e repita.';
    case 'prompt_too_large': return 'O texto é grande demais para um pedido só. Divida em partes menores.';
    case 'empty_completion': return 'A IA não devolveu texto. Tente com um trecho menor.';
    default: return 'A conexão com a IA falhou. O que já foi feito está mantido; clique de novo para continuar.';
  }
}

/**
 * Um pedido de texto à IA. Lança Error com a mensagem pronta para o usuário
 * (e .cancelado = true quando foi ele quem parou).
 */
export async function pedirTexto(prompt, { sinal = null, aoTexto = null, nivel = 'default' } = {}) {
  const ia = await obterIA();
  if (!ia) {
    const erro = new Error('A IA não está disponível nesta visualização.');
    erro.indisponivel = true;
    throw erro;
  }
  try {
    const r = await ia(prompt, { modelTier: nivel, ...(sinal ? { signal: sinal } : {}), ...(aoTexto ? { onText: ({ text }) => aoTexto(text) } : {}) });
    return { texto: String(r.text || ''), truncado: Boolean(r.truncated) };
  } catch (e) {
    const mensagem = mensagemDaIA(e);
    const erro = new Error(mensagem || 'Pedido cancelado.');
    erro.cancelado = mensagem === null;
    erro.codigo = e && e.code;
    erro.parcial = e && e.text;
    throw erro;
  }
}
