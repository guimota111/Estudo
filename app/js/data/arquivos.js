// Arquivos (capacidade `assets`): originais e textos extraídos. No banco fica só o id.
// Fora do Claude (teste local), os arquivos ficam em memória.

const MENSAGENS = {
  too_large: 'O arquivo passa do limite de 32 MB. Divida por capítulo e envie as partes.',
  unsupported_type: 'Este tipo de arquivo não é aceito pelo armazenamento.',
  quota_or_state: 'O espaço de arquivos deste artefato está cheio (ou o artefato não aceita arquivos agora). Apague materiais que não usa mais.',
  rate_limited: 'Muitos envios em pouco tempo. Espere um pouco e tente de novo.',
  upstream_auth: 'Sua sessão expirou. Recarregue a página e entre de novo.',
  store_unavailable: 'O armazenamento de arquivos não respondeu. Tente de novo em instantes.',
  not_granted: 'Esta visualização não tem acesso aos arquivos.',
};

export function mensagemDeArquivo(e) {
  return MENSAGENS[e && e.code] || 'Não foi possível guardar o arquivo.';
}

export async function criarArquivos({ local = false } = {}) {
  let assets = null;
  try { assets = window.claude?.use ? await window.claude.use('assets') : null; } catch (e) { assets = null; }
  if (assets) {
    return {
      disponivel: true,
      async guardar(blob, tipo) {
        try { return (await assets.upload(blob, { type: tipo })).id; } catch (e) { throw new Error(mensagemDeArquivo(e)); }
      },
      async lerTexto(id) {
        const r = await fetch(`/_blob/${id}`);
        if (!r.ok) throw new Error('O arquivo não foi encontrado no armazenamento.');
        return r.text();
      },
      async apagar(id) { try { await assets.delete(id); } catch (e) { /* já apagado ou sem permissão: o registro sai do banco de qualquer forma */ } },
      async uso() { try { return (await assets.list()).usage; } catch (e) { return null; } },
    };
  }
  if (local) {
    const memoria = new Map();
    let n = 0;
    return {
      disponivel: true,
      async guardar(blob) { const id = `local${String(++n).padStart(4, '0')}`; memoria.set(id, blob); return id; },
      async lerTexto(id) { if (!memoria.has(id)) throw new Error('O arquivo não foi encontrado no armazenamento.'); return memoria.get(id).text(); },
      async apagar(id) { memoria.delete(id); },
      async uso() { return { files: memoria.size, bytes: [...memoria.values()].reduce((s, b) => s + b.size, 0), maxFiles: 1000, maxBytes: 1e9 }; },
    };
  }
  return { disponivel: false, async guardar() { throw new Error(MENSAGENS.not_granted); }, async lerTexto() { throw new Error(MENSAGENS.not_granted); }, async apagar() {}, async uso() { return null; } };
}
