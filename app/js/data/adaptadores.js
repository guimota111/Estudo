// Adaptadores de armazenamento. O app fala sempre com esta interface:
//   lerColecao(caminho) → { docs: { id: doc }, confirmado }
//   gravar(caminho, id, doc), apagar(caminho, id)
//   assinar(caminho, aoMudar({ docs, confirmado }), aoErrar(erro)) → cancelar()

/** Em memória: usado nos testes e no modo local de desenvolvimento. */
export function adaptadorMemoria(inicial = {}) {
  const dados = new Map();
  const ouvintes = new Map();
  for (const [caminho, docs] of Object.entries(inicial)) {
    dados.set(caminho, new Map(Object.entries(structuredClone(docs))));
  }
  const foto = (caminho) => ({
    docs: Object.fromEntries([...(dados.get(caminho) || new Map())].map(([id, d]) => [id, structuredClone(d)])),
    confirmado: true,
  });
  const avisar = (caminho) => { for (const fn of ouvintes.get(caminho) || []) fn(foto(caminho)); };
  return {
    tipo: 'memoria',
    async lerColecao(caminho) { return foto(caminho); },
    async gravar(caminho, id, doc) {
      if (!dados.has(caminho)) dados.set(caminho, new Map());
      dados.get(caminho).set(id, structuredClone(doc));
      avisar(caminho);
    },
    async apagar(caminho, id) {
      dados.get(caminho)?.delete(id);
      avisar(caminho);
    },
    assinar(caminho, aoMudar) {
      if (!ouvintes.has(caminho)) ouvintes.set(caminho, new Set());
      ouvintes.get(caminho).add(aoMudar);
      queueMicrotask(() => aoMudar(foto(caminho)));
      return () => ouvintes.get(caminho)?.delete(aoMudar);
    },
    despejar() {
      const saida = {};
      for (const [caminho, docs] of dados) if (docs.size) saida[caminho] = foto(caminho).docs;
      return saida;
    },
  };
}

/** Sobre a capacidade `db` do artefato. Um documento por item; cada coleção é lida inteira. */
export function adaptadorDb(db) {
  const paraDocs = (snap) => {
    const docs = {};
    for (const d of snap.docs) if (d.exists) docs[d.id] = structuredClone(d.data());
    return { docs, confirmado: !snap.metadata.fromCache };
  };
  return {
    tipo: 'db',
    async lerColecao(caminho) { return paraDocs(await db.collection(caminho).get()); },
    gravar(caminho, id, doc) { return db.collection(caminho).doc(id).set(doc); },
    apagar(caminho, id) { return db.collection(caminho).doc(id).delete(); },
    assinar(caminho, aoMudar, aoErrar) {
      return db.collection(caminho).onSnapshot((snap) => aoMudar(paraDocs(snap)), (e) => aoErrar && aoErrar(e));
    },
  };
}
