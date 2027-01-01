// Trechos escolhidos para gerar questões (trechoId → materialId). Fica na memória da página.
export const selecao = new Map();
export const alternar = (trechoId, materialId, marcado) => { if (marcado) selecao.set(trechoId, materialId); else selecao.delete(trechoId); };
export const referencias = () => [...selecao].map(([trechoId, materialId]) => ({ trechoId, materialId }));
