// Tela Biblioteca: envio em lote (.pdf, .md, .txt), materiais por tema, leitura por trechos e busca no texto.
import { h, vazio, campo, seletor, torrada, confirmar, abrirDialogo } from './dom.js';
import { dados, escolherTemas, tituloDosTemas } from './comum.js';
import { tentar } from './acoes.js';
import { extrairTextoDoPDF } from './pdf.js';
import { pedirTexto, obterIA } from './ia.js';
import { carregarTexto, guardarTexto, esquecerTexto, textoCarregado } from './textos.js';
import { selecao, alternar } from './selecao.js';
import { TIPOS_MATERIAL, ROTULO_TIPO_MATERIAL, SITUACOES_MATERIAL, ROTULO_SITUACAO_MATERIAL, motivoDaRecusa, extensaoDe, hashDoArquivo, tituloDoArquivo, dividirEmTrechos, novoMaterial, buscarNoTexto, temasDoTrecho } from '../core/biblioteca.js';
import { promptTemasDosTrechos, validarTemasDosTrechos } from '../core/geracao.js';
import { extrairJSONTolerante } from '../core/importacao.js';
import { montarArvore, folhasDoTema } from '../core/edital.js';
import { novoId } from '../core/sessao.js';
import { dataBR } from '../core/tempo.js';

export const ui = { lendo: null, trechoId: null, busca: '', tipo: '', situacao: '', temaIds: [], consulta: '', resultados: null, buscando: '', fila: [], enviando: false, sugerindo: null, uso: undefined };
const LOTE_TEMAS = 25;
const normal = (t) => String(t || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
let iaDisponivel = null;
obterIA().then((ia) => { iaDisponivel = Boolean(ia); });

/** Abre um material no leitor (usado também pela tela de questões e pelo diálogo do tema). */
export function abrirMaterial(app, materialId, trechoId = null) {
  ui.lendo = materialId;
  ui.trechoId = trechoId;
  app.ir('biblioteca');
}

async function enviarArquivos(app, arquivos) {
  if (ui.enviando) return;
  ui.enviando = true;
  const itens = [...arquivos].map((arquivo) => ({ arquivo, nome: arquivo.name, estado: 'na fila', detalhe: '' }));
  ui.fila = [...itens, ...ui.fila.filter((i) => i.estado !== 'na fila')];
  const marcar = (item, estado, detalhe = '') => { item.estado = estado; item.detalhe = detalhe; app.redesenhar(); };
  for (const item of itens) {
    const { arquivo } = item;
    try {
      const recusa = motivoDaRecusa({ nome: arquivo.name, tamanho: arquivo.size });
      if (recusa) { marcar(item, 'recusado', recusa); continue; }
      marcar(item, 'lendo');
      const bytes = await arquivo.arrayBuffer();
      const hash = await hashDoArquivo(bytes);
      const igual = app.store.materiais().find((m) => m.hash === hash);
      if (igual) { marcar(item, 'duplicado', `Já está na biblioteca como "${igual.titulo}". Não foi enviado de novo.`); continue; }
      const formato = extensaoDe(arquivo.name);
      const id = novoId('m');
      let trechos, paginas = null, caracteres = 0;
      if (formato === 'pdf') {
        const r = await extrairTextoDoPDF(arquivo, (n, total) => { item.detalhe = `página ${n} de ${total}`; const el = document.getElementById(`fila-${itens.indexOf(item)}`); if (el) el.textContent = item.detalhe; });
        if (r.escaneado) { marcar(item, 'recusado', 'O PDF quase não tem texto: parece escaneado (imagem). O app ainda não faz OCR; envie uma versão com texto selecionável.'); continue; }
        paginas = r.paginas.length;
        caracteres = r.caracteres;
        trechos = dividirEmTrechos({ materialId: id, formato, paginas: r.paginas });
      } else {
        const texto = new TextDecoder('utf-8').decode(bytes);
        caracteres = texto.replace(/\s/g, '').length;
        trechos = dividirEmTrechos({ materialId: id, formato, texto });
      }
      if (!trechos.length) { marcar(item, 'recusado', 'Não há texto aproveitável neste arquivo.'); continue; }
      marcar(item, 'guardando', `${trechos.length} trechos`);
      const textoAssetId = await app.arquivos.guardar(new Blob([JSON.stringify({ versao: 1, materialId: id, trechos })], { type: 'application/json' }), 'application/json');
      let originalAssetId = null, semOriginal = '';
      try {
        const tipo = { pdf: 'application/pdf', md: 'text/markdown', txt: 'text/plain' }[formato];
        originalAssetId = await app.arquivos.guardar(new Blob([bytes], { type: tipo }), tipo);
      } catch (e) { semOriginal = ` O arquivo original não foi guardado (${e.message}); o texto extraído, sim.`; }
      await app.store.salvarMaterial(novoMaterial({
        id, titulo: tituloDoArquivo(arquivo.name), tipo: formato === 'pdf' ? 'pdf_curso' : 'transcricao', formato, nomeArquivo: arquivo.name, tamanho: arquivo.size,
        hash, paginas, caracteres, trechos: trechos.length, originalAssetId, textoAssetId,
      }, app.agora()));
      guardarTexto(id, trechos);
      marcar(item, 'pronto', `${trechos.length} trechos${paginas ? `, ${paginas} páginas` : ''}.${semOriginal}`);
    } catch (e) {
      marcar(item, 'falhou', e.message || String(e));
    }
  }
  ui.enviando = false;
  ui.uso = undefined;
  app.redesenhar();
}

async function editarMaterial(app, m) {
  const d = dados(app);
  const f = { titulo: m.titulo, tipo: m.tipo, situacao: m.situacao, fonte: m.fonte || '', data: m.data || '', temas: [...(m.temas || [])] };
  const linhaTemas = h('span');
  const desenhar = () => { linhaTemas.textContent = f.temas.length ? tituloDosTemas(f.temas, d, { max: 4 }) : 'Sem tema'; linhaTemas.className = f.temas.length ? '' : 'suave pequeno'; };
  desenhar();
  return abrirDialogo({
    titulo: 'Dados do material',
    corpo: [
      campo('Título', h('input', { type: 'text', id: 'mat-titulo', value: f.titulo, oninput: (e) => { f.titulo = e.target.value; } })),
      h('div', { class: 'campos' },
        campo('Tipo', seletor('mat-tipo', TIPOS_MATERIAL.map((t) => ({ valor: t, rotulo: ROTULO_TIPO_MATERIAL[t] })), f.tipo, (v) => { f.tipo = v; })),
        campo('Situação', seletor('mat-situacao', SITUACOES_MATERIAL.map((t) => ({ valor: t, rotulo: ROTULO_SITUACAO_MATERIAL[t] })), f.situacao, (v) => { f.situacao = v; })),
        campo('Data do material', h('input', { type: 'date', id: 'mat-data', value: f.data, oninput: (e) => { f.data = e.target.value; } }))),
      campo('Fonte', h('input', { type: 'text', id: 'mat-fonte', value: f.fonte, placeholder: 'Curso, autor, edição, link', oninput: (e) => { f.fonte = e.target.value; } })),
      h('div', { class: 'pilha-curta' }, h('span', { class: 'rotulo' }, 'Temas do material inteiro'), linhaTemas,
        h('div', null, h('button', { class: 'botao pequeno', type: 'button', onclick: async () => { const r = await escolherTemas(app, f.temas); if (r) { f.temas = r; desenhar(); } } }, 'Escolher temas')),
        h('p', { class: 'suave pequeno' }, 'Valem para os trechos que não tiverem tema próprio.')),
      h('p', { class: 'suave pequeno' }, `${m.nomeArquivo} · ${(m.tamanho / 1048576).toFixed(1)} MB · ${m.trechos} trechos${m.paginas ? ` · ${m.paginas} páginas` : ''} · enviado em ${dataBR(m.criadoEm.slice(0, 10), true)}`),
    ],
    acoes: [{ rotulo: 'Cancelar', valor: null }, { rotulo: 'Salvar', classe: 'primario', aoClicar: async () => {
      if (!f.titulo.trim()) throw new Error('Dê um título ao material.');
      const atual = app.store.materiais().find((x) => x.id === m.id) || m;
      await app.store.salvarMaterial({ ...atual, titulo: f.titulo.trim(), tipo: f.tipo, situacao: f.situacao, fonte: f.fonte.trim(), data: f.data || null, temas: f.temas });
    } }],
  });
}

async function apagarMaterial(app, m) {
  const ok = await confirmar('Apagar o material?', `"${m.titulo}" sai da biblioteca e os arquivos guardados são apagados. As questões já geradas a partir dele continuam no banco, com a citação.`, { rotulo: 'Apagar', perigo: true });
  if (!ok) return;
  await tentar(async () => {
    await app.store.apagarMaterial(m.id);
    for (const id of [m.textoAssetId, m.originalAssetId]) if (id) await app.arquivos.apagar(id);
    esquecerTexto(m.id);
    for (const [trechoId, materialId] of selecao) if (materialId === m.id) selecao.delete(trechoId);
    ui.uso = undefined;
  }, 'Material apagado.');
}

async function buscar(app) {
  const consulta = ui.consulta.trim();
  if (consulta.length < 2) { ui.resultados = null; return app.redesenhar(); }
  const materiais = app.store.materiais().filter((m) => m.situacao !== 'arquivado' && m.textoAssetId);
  const carregados = [];
  let falhas = 0;
  for (const [i, m] of materiais.entries()) {
    ui.buscando = `Lendo os textos: ${i + 1} de ${materiais.length}…`;
    if (!textoCarregado(m.id)) app.redesenhar();
    try { carregados.push({ id: m.id, titulo: m.titulo, trechos: (await carregarTexto(app, m)).trechos }); } catch (e) { falhas += 1; }
  }
  ui.buscando = '';
  ui.resultados = { ...buscarNoTexto(carregados, consulta), consulta, falhas };
  return app.redesenhar();
}

function folhasDoEdital(d) {
  return montarArvore(d.disciplinas, d.temas).flatMap((disc) => disc.temas.flatMap((t) => folhasDoTema(t).map((f) => ({ id: f.id, caminho: [disc.nome, f.paiId ? t.titulo : null, f.titulo].filter(Boolean).join(' › ') }))));
}

/** Um clique: a IA sugere temas para os trechos sem tema. As sugestões ficam pendentes até você confirmar. */
async function sugerirTemas(app, materialId) {
  if (ui.sugerindo) return;
  const d = dados(app);
  const folhas = folhasDoEdital(d);
  if (!folhas.length) return torrada('Não há edital cadastrado para classificar os trechos.', 'erro');
  const ids = new Set(folhas.map((f) => f.id));
  let m = d.materiais.find((x) => x.id === materialId);
  let texto;
  try { texto = await carregarTexto(app, m); } catch (e) { return torrada(e.message, 'erro'); }
  const pendentes = texto.trechos.filter((t) => !(m.temasPorTrecho?.[t.id] || []).length && !(m.sugestoes?.[t.id] || []).length);
  if (!pendentes.length) return torrada('Todos os trechos já têm tema ou sugestão.');
  ui.sugerindo = { feito: 0, total: Math.ceil(pendentes.length / LOTE_TEMAS), erro: null };
  app.redesenhar();
  try {
    for (let i = 0; i < pendentes.length; i += LOTE_TEMAS) {
      const lote = pendentes.slice(i, i + LOTE_TEMAS);
      const { texto: resposta } = await pedirTexto(promptTemasDosTrechos(lote, folhas));
      const novas = validarTemasDosTrechos(extrairJSONTolerante(resposta).itens, lote, ids);
      m = app.store.materiais().find((x) => x.id === materialId);
      await app.store.salvarMaterial({ ...m, sugestoes: { ...(m.sugestoes || {}), ...novas } });
      ui.sugerindo.feito += 1;
      app.redesenhar();
    }
    ui.sugerindo = null;
  } catch (e) {
    ui.sugerindo = e.cancelado ? null : { ...ui.sugerindo, erro: e.message };
  }
  return app.redesenhar();
}

function resolverSugestoes(app, m, trechoIds, aceitar) {
  const sugestoes = { ...(m.sugestoes || {}) };
  const temasPorTrecho = { ...(m.temasPorTrecho || {}) };
  for (const id of trechoIds) {
    if (aceitar && sugestoes[id]) temasPorTrecho[id] = sugestoes[id];
    delete sugestoes[id];
  }
  return tentar(() => app.store.salvarMaterial({ ...m, sugestoes, temasPorTrecho }));
}

function vistaLeitura(app, d, m) {
  const texto = textoCarregado(m.id);
  const voltar = h('button', { class: 'botao', type: 'button', onclick: () => { ui.lendo = null; ui.trechoId = null; app.ir('biblioteca'); } }, '‹ Biblioteca');
  if (!texto) {
    carregarTexto(app, m).then(() => app.redesenhar(), (e) => { ui.erroLeitura = e.message; app.redesenhar(); });
    return h('div', { class: 'pilha' }, h('div', null, voltar), ui.erroLeitura ? h('div', { class: 'aviso critico' }, ui.erroLeitura) : h('p', { class: 'carregando' }, `Abrindo "${m.titulo}"…`));
  }
  ui.erroLeitura = null;
  const trechos = texto.trechos;
  const i = Math.max(0, trechos.findIndex((t) => t.id === ui.trechoId));
  const t = trechos[i];
  ui.trechoId = t.id;
  const proprios = m.temasPorTrecho?.[t.id] || [];
  const sugeridos = (m.sugestoes?.[t.id] || []).filter((id) => d.temaPorId.has(id));
  const nSugestoes = Object.keys(m.sugestoes || {}).length;
  const semTema = trechos.filter((x) => !(m.temasPorTrecho?.[x.id] || []).length && !(m.sugestoes?.[x.id] || []).length).length;
  const ir = (n) => { ui.trechoId = trechos[n].id; app.ir('biblioteca'); };
  const nSel = [...selecao.values()].filter((id) => id === m.id).length;
  const lista = h('ul', { class: 'lista-trechos' }, trechos.map((x, n) => h('li', { class: x.id === t.id ? 'atual' : null },
    h('input', { type: 'checkbox', 'aria-label': `Selecionar ${x.titulo} para gerar questões`, checked: selecao.has(x.id), onchange: (e) => { alternar(x.id, m.id, e.target.checked); app.redesenhar(); } }),
    h('button', { type: 'button', onclick: () => ir(n) }, h('span', null, x.titulo),
      (m.temasPorTrecho?.[x.id] || []).length ? h('small', null, tituloDosTemas(m.temasPorTrecho[x.id], d, { max: 1 })) : ((m.sugestoes?.[x.id] || []).length ? h('small', null, 'sugestão pendente') : null)))));
  return h('div', { class: 'pilha' },
    h('div', { class: 'fila entre' },
      h('div', { class: 'fila' }, voltar, h('h2', null, m.titulo)),
      h('div', { class: 'fila' },
        h('div', { style: { width: '150px' } }, seletor('leitura-situacao', SITUACOES_MATERIAL.map((s) => ({ valor: s, rotulo: ROTULO_SITUACAO_MATERIAL[s] })), m.situacao, (v) => tentar(() => app.store.salvarMaterial({ ...m, situacao: v })))),
        h('button', { class: 'botao', type: 'button', onclick: () => editarMaterial(app, m) }, 'Dados'),
        h('a', { class: ['botao', selecao.size ? 'primario' : ''], href: '#questoes', onclick: (e) => { e.preventDefault(); app.abrirGerador(); } }, `Gerar questões (${selecao.size} ${selecao.size === 1 ? 'trecho' : 'trechos'})`))),
    ui.sugerindo?.erro ? h('div', { class: 'aviso critico' }, ui.sugerindo.erro, h('button', { class: 'botao pequeno', type: 'button', onclick: () => { ui.sugerindo = null; app.redesenhar(); } }, 'Fechar')) : null,
    h('div', { class: 'fila' },
      iaDisponivel === false || !semTema ? null : h('button', { class: 'botao pequeno', type: 'button', disabled: Boolean(ui.sugerindo && !ui.sugerindo.erro), onclick: () => sugerirTemas(app, m.id) },
        ui.sugerindo && !ui.sugerindo.erro ? `Classificando: pedido ${ui.sugerindo.feito + 1} de ${ui.sugerindo.total}…` : `Sugerir temas com a IA para ${semTema} ${semTema === 1 ? 'trecho' : 'trechos'} (${Math.ceil(semTema / LOTE_TEMAS)} ${Math.ceil(semTema / LOTE_TEMAS) === 1 ? 'pedido' : 'pedidos'})`),
      nSugestoes ? h('button', { class: 'botao pequeno', type: 'button', onclick: async () => { if (await confirmar('Confirmar todas as sugestões?', `${nSugestoes} ${nSugestoes === 1 ? 'trecho recebe' : 'trechos recebem'} os temas sugeridos pela IA. Você pode trocar depois, trecho a trecho.`, { rotulo: 'Confirmar todas' })) resolverSugestoes(app, m, Object.keys(m.sugestoes), true); } }, `Confirmar as ${nSugestoes} sugestões`) : null,
      nSel ? h('button', { class: 'botao pequeno fantasma', type: 'button', onclick: () => { for (const x of trechos) selecao.delete(x.id); app.redesenhar(); } }, `Limpar seleção (${nSel})`) : null),
    h('div', { class: 'leitor' },
      h('nav', { class: 'cartao justo', 'aria-label': 'Trechos' }, lista),
      h('article', { class: 'cartao pilha' },
        h('div', { class: 'fila entre' },
          h('div', null, h('h3', null, t.titulo), h('span', { class: 'suave pequeno num' }, `Trecho ${i + 1} de ${trechos.length}${t.pagina ? ` · página ${t.pagina}` : ''}`)),
          h('div', { class: 'fila' },
            h('button', { class: 'botao pequeno', type: 'button', disabled: i === 0, onclick: () => ir(i - 1) }, '‹ Anterior'),
            h('button', { class: 'botao pequeno', type: 'button', disabled: i >= trechos.length - 1, onclick: () => ir(i + 1) }, 'Próximo ›'))),
        h('div', { class: 'fila' },
          h('span', { class: proprios.length || (m.temas || []).length ? 'pequeno' : 'suave pequeno' }, proprios.length ? `Temas: ${tituloDosTemas(proprios, d, { max: 3 })}` : ((m.temas || []).length ? `Temas do material: ${tituloDosTemas(m.temas, d, { max: 3 })}` : 'Trecho sem tema')),
          h('button', { class: 'botao pequeno', type: 'button', onclick: async () => { const r = await escolherTemas(app, proprios, { titulo: 'Temas deste trecho' }); if (r) { const temasPorTrecho = { ...(m.temasPorTrecho || {}) }; if (r.length) temasPorTrecho[t.id] = r; else delete temasPorTrecho[t.id]; const sugestoes = { ...(m.sugestoes || {}) }; delete sugestoes[t.id]; tentar(() => app.store.salvarMaterial({ ...m, temasPorTrecho, sugestoes })); } } }, 'Temas do trecho'),
          h('label', { class: 'marcar' }, h('input', { type: 'checkbox', id: 'sel-trecho', checked: selecao.has(t.id), onchange: (e) => { alternar(t.id, m.id, e.target.checked); app.redesenhar(); } }), h('span', null, 'Usar para gerar questões'))),
        sugeridos.length ? h('div', { class: 'aviso info' }, h('span', { class: 'cresce' }, `Sugestão da IA: ${tituloDosTemas(sugeridos, d, { max: 3 })}`),
          h('button', { class: 'botao pequeno', type: 'button', onclick: () => resolverSugestoes(app, m, [t.id], true) }, 'Confirmar'),
          h('button', { class: 'botao pequeno', type: 'button', onclick: () => resolverSugestoes(app, m, [t.id], false) }, 'Descartar')) : null,
        h('p', { class: 'texto-questao texto-leitura' }, t.texto))));
}

function vistaLista(app, d) {
  const arquivo = h('input', { type: 'file', id: 'bib-arquivos', multiple: true, accept: '.pdf,.md,.txt,.markdown,application/pdf,text/plain,text/markdown', hidden: true, onchange: (e) => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) enviarArquivos(app, fs); } });
  if (ui.uso === undefined && app.arquivos.disponivel) { ui.uso = null; app.arquivos.uso().then((u) => { ui.uso = u; if (u) app.redesenhar(); }); }
  const q = normal(ui.busca.trim());
  const visiveis = d.materiais.filter((m) => {
    if (ui.tipo && m.tipo !== ui.tipo) return false;
    if (ui.situacao ? m.situacao !== ui.situacao : m.situacao === 'arquivado') return false;
    if (ui.temaIds.length && !ui.temaIds.some((id) => (m.temas || []).includes(id) || Object.values(m.temasPorTrecho || {}).some((l) => l.includes(id)))) return false;
    if (q && !normal(`${m.titulo} ${m.fonte} ${m.nomeArquivo}`).includes(q)) return false;
    return true;
  }).sort((a, b) => (a.criadoEm < b.criadoEm ? 1 : -1));

  const cabecalho = h('section', { class: 'cartao pilha' },
    h('div', { class: 'fila entre' },
      h('div', null, h('h2', null, `Biblioteca: ${d.materiais.length} ${d.materiais.length === 1 ? 'material' : 'materiais'}`),
        h('p', { class: 'suave pequeno' }, `Aceita .pdf, .md e .txt, até 32 MB por arquivo. O texto é extraído no seu navegador.${ui.uso ? ` Espaço usado: ${(ui.uso.bytes / 1048576).toFixed(1)} MB de ${(ui.uso.maxBytes / 1048576).toFixed(0)} MB.` : ''}`)),
      h('button', { class: 'botao primario', type: 'button', disabled: ui.enviando || !app.arquivos.disponivel || !app.store.podeGravar(), onclick: () => arquivo.click() }, ui.enviando ? 'Enviando…' : 'Enviar arquivos')),
    !app.arquivos.disponivel ? h('div', { class: 'aviso' }, 'Esta visualização não tem acesso ao armazenamento de arquivos; o envio fica desligado.') : null,
    h('div', { class: 'campos' },
      campo('Filtrar por título', h('input', { type: 'search', id: 'bib-busca', value: ui.busca, oninput: (e) => { ui.busca = e.target.value; }, onchange: () => app.redesenhar(), onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); } })),
      campo('Tipo', seletor('bib-tipo', [{ valor: '', rotulo: 'Todos' }, ...TIPOS_MATERIAL.map((t) => ({ valor: t, rotulo: ROTULO_TIPO_MATERIAL[t] }))], ui.tipo, (v) => { ui.tipo = v; app.redesenhar(); })),
      campo('Situação', seletor('bib-situacao', [{ valor: '', rotulo: 'Ativos' }, ...SITUACOES_MATERIAL.map((t) => ({ valor: t, rotulo: ROTULO_SITUACAO_MATERIAL[t] }))], ui.situacao, (v) => { ui.situacao = v; app.redesenhar(); })),
      h('div', { class: 'pilha-curta' }, h('span', { class: 'rotulo' }, 'Tema'),
        h('div', { class: 'fila' }, h('span', { class: ui.temaIds.length ? 'pequeno' : 'suave pequeno' }, ui.temaIds.length ? tituloDosTemas(ui.temaIds, d, { max: 2 }) : 'Todos'),
          h('button', { class: 'botao pequeno', type: 'button', onclick: async () => { const r = await escolherTemas(app, ui.temaIds, { titulo: 'Materiais destes temas' }); if (r) { ui.temaIds = r; app.redesenhar(); } } }, 'Escolher'),
          ui.temaIds.length ? h('button', { class: 'botao pequeno fantasma', type: 'button', onclick: () => { ui.temaIds = []; app.redesenhar(); } }, 'Limpar') : null))),
    h('form', { class: 'fila', onsubmit: (e) => { e.preventDefault(); buscar(app); } },
      h('input', { type: 'search', id: 'bib-consulta', class: 'cresce', value: ui.consulta, placeholder: 'Buscar dentro do texto dos materiais', 'aria-label': 'Buscar no texto', oninput: (e) => { ui.consulta = e.target.value; } }),
      h('button', { class: 'botao', type: 'submit', disabled: Boolean(ui.buscando) || !d.materiais.length }, ui.buscando || 'Buscar no texto')));

  const fila = ui.fila.length ? h('section', { class: 'cartao pilha-curta' },
    h('div', { class: 'fila entre' }, h('h2', null, 'Envios'), ui.enviando ? null : h('button', { class: 'botao pequeno fantasma', type: 'button', onclick: () => { ui.fila = []; app.redesenhar(); } }, 'Limpar lista')),
    h('ul', { class: 'lista' }, ui.fila.map((item, n) => h('li', null,
      h('span', { class: ['pilula', { pronto: 'ok', recusado: 'critico', falhou: 'critico', duplicado: 'alerta' }[item.estado] || ''] }, item.estado),
      h('div', { class: 'cresce' }, h('div', null, item.nome), h('div', { class: 'suave pequeno', id: `fila-${n}` }, item.detalhe)))))) : null;

  let resultados = null;
  if (ui.resultados) {
    const r = ui.resultados;
    resultados = h('section', { class: 'cartao pilha-curta' },
      h('div', { class: 'fila entre' }, h('h2', null, `"${r.consulta}": ${r.total} ${r.total === 1 ? 'trecho' : 'trechos'}`),
        h('button', { class: 'botao pequeno fantasma', type: 'button', onclick: () => { ui.resultados = null; app.redesenhar(); } }, 'Fechar')),
      r.falhas ? h('div', { class: 'aviso' }, `${r.falhas} ${r.falhas === 1 ? 'material não pôde ser lido' : 'materiais não puderam ser lidos'} e ficou fora da busca.`) : null,
      r.resultados.length ? h('ul', { class: 'lista' }, r.resultados.map((x) => h('li', null, h('button', { class: 'resultado-busca', type: 'button', onclick: () => abrirMaterial(app, x.materialId, x.trechoId) },
        h('strong', null, `${x.materialTitulo} · ${x.titulo}`), h('span', { class: 'suave pequeno' }, x.recorte))))) : h('p', { class: 'suave' }, 'Nenhum trecho contém todas as palavras.'),
      r.total > r.resultados.length ? h('p', { class: 'suave pequeno' }, `Mostrando os primeiros ${r.resultados.length}.`) : null);
  }

  let lista;
  if (!d.materiais.length) lista = vazio('Nenhum material enviado', 'Envie transcrições, PDFs de curso, livros, leis ou provas. Os arquivos ficam no armazenamento deste artefato e o texto vira trechos para leitura, busca e geração de questões.');
  else if (!visiveis.length) lista = vazio('Nada encontrado', 'Nenhum material combina com os filtros.');
  else {
    lista = h('section', { class: 'cartao justo' }, h('ul', { class: 'lista' }, visiveis.map((m) => {
      const comTema = Object.keys(m.temasPorTrecho || {}).length;
      return h('li', { class: 'item-questao' },
        h('div', { class: 'cresce pilha-curta' },
          h('div', { class: 'fila' }, h('strong', null, m.titulo), h('span', { class: 'pilula' }, ROTULO_TIPO_MATERIAL[m.tipo]),
            h('span', { class: ['pilula', m.situacao === 'lido' ? 'ok' : ''] }, ROTULO_SITUACAO_MATERIAL[m.situacao])),
          h('div', { class: 'suave pequeno' }, [`${m.trechos} trechos`, m.paginas ? `${m.paginas} páginas` : null, m.fonte || null, m.data ? dataBR(m.data, true) : null].filter(Boolean).join(' · ')),
          h('div', { class: 'suave pequeno' }, `${(m.temas || []).length ? tituloDosTemas(m.temas, d, { max: 3 }) : 'Sem tema no material'} · ${comTema} ${comTema === 1 ? 'trecho com tema próprio' : 'trechos com tema próprio'}${Object.keys(m.sugestoes || {}).length ? ` · ${Object.keys(m.sugestoes).length} sugestões da IA a confirmar` : ''}`)),
        h('div', { class: 'fila' },
          h('button', { class: 'botao pequeno primario', type: 'button', onclick: () => { if (m.situacao === 'a_ler') tentar(() => app.store.salvarMaterial({ ...m, situacao: 'lendo' })); abrirMaterial(app, m.id); } }, 'Ler'),
          h('button', { class: 'botao pequeno', type: 'button', onclick: () => editarMaterial(app, m) }, 'Dados'),
          h('button', { class: 'botao pequeno perigo', type: 'button', onclick: () => apagarMaterial(app, m) }, 'Apagar')));
    })));
  }
  return h('div', { class: 'pilha' }, cabecalho, fila, resultados, lista, arquivo);
}

export function render(app) {
  const d = dados(app);
  const m = ui.lendo ? d.materiais.find((x) => x.id === ui.lendo) : null;
  if (ui.lendo && !m && app.store.estado.pronto) ui.lendo = null;
  return m ? vistaLeitura(app, d, m) : vistaLista(app, d);
}

export { temasDoTrecho };
