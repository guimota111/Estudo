// Textos dos materiais: lidos do armazenamento de arquivos sob demanda e guardados na memória da página.
const cache = new Map(); // materialId → { trechos, porId }
const emCurso = new Map();

export function textoCarregado(materialId) {
  return cache.get(materialId) || null;
}

export function guardarTexto(materialId, trechos) {
  const entrada = { trechos, porId: new Map(trechos.map((t) => [t.id, t])) };
  cache.set(materialId, entrada);
  return entrada;
}

export function esquecerTexto(materialId) {
  cache.delete(materialId);
}

/** Carrega os trechos de um material. Lança Error com mensagem para o usuário. */
export async function carregarTexto(app, material) {
  if (cache.has(material.id)) return cache.get(material.id);
  if (emCurso.has(material.id)) return emCurso.get(material.id);
  const promessa = (async () => {
    if (!material.textoAssetId) throw new Error(`"${material.titulo}" não tem texto extraído.`);
    const bruto = await app.arquivos.lerTexto(material.textoAssetId);
    let dados;
    try { dados = JSON.parse(bruto); } catch (e) { throw new Error(`O texto de "${material.titulo}" está corrompido.`); }
    if (!dados || !Array.isArray(dados.trechos)) throw new Error(`O texto de "${material.titulo}" está em formato desconhecido.`);
    return guardarTexto(material.id, dados.trechos.filter((t) => t && typeof t.id === 'string' && typeof t.texto === 'string'));
  })();
  emCurso.set(material.id, promessa);
  try { return await promessa; } finally { emCurso.delete(material.id); }
}

/** Trechos pedidos por id, de vários materiais: [{ materialId, trechoId }] → [{ ...trecho, materialId }]. */
export async function carregarTrechos(app, materiais, refs) {
  const porMaterial = new Map(materiais.map((m) => [m.id, m]));
  const saida = [];
  for (const ref of refs) {
    const m = porMaterial.get(ref.materialId);
    if (!m) continue;
    const texto = await carregarTexto(app, m);
    const t = texto.porId.get(ref.trechoId);
    if (t) saida.push({ ...t, materialId: m.id, materialTitulo: m.titulo });
  }
  return saida;
}
