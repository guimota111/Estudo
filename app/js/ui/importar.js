// Importação de provas antigas: texto colado ou PDF da prova e do gabarito.
// A IA (ou a numeração) só separa as questões; o gabarito vem do arquivo, lido por código.
// Nada é salvo antes da conferência lado a lado.
import { h, vazio, campo, seletor, torrada, confirmar } from './dom.js';
import { dados, escolherTemas, tituloDosTemas } from './comum.js';
import { lerArquivoDeTexto } from './pdf.js';
import { pedirTexto, obterIA } from './ia.js';
import { normalizar, dividirEmBlocos, separarPorNumeracao, interpretarGabarito, extrairJSONTolerante, validarQuestaoDaIA, conferirLiteral, juntarQuestoes, promptSeparar, promptTemas, validarTemasDaIA } from '../core/importacao.js';
import { novaQuestao, validarQuestao, LETRAS } from '../core/questoes.js';
import { montarArvore, folhasDoTema } from '../core/edital.js';
import { novoId } from '../core/sessao.js';

const PROVAS = [
  ['PCDF, Perito Médico-Legista 2014 (Fundação Universa)', null],
  ['PC-MG 2025 (FGV)', 'https://www.pciconcursos.com.br/provas/download/medico-legista-policia-civil-mg-fgv-2025'],
  ['PC-PI 2025 (FGV)', 'https://www.pciconcursos.com.br/provas/download/perito-medico-legista-policia-civil-do-piaui-fgv-2025'],
  ['GO 2024, Anatomia Patológica (Iades)', 'https://www.pciconcursos.com.br/provas/download/medico-legista-de-3-classe-especialista-em-anatomia-patologica-sead-go-iades-2024'],
  ['PC-MA 2018 (Cebraspe)', 'https://www.pciconcursos.com.br/provas/download/medico-legista-policia-civil-ma-cebraspe-2018'],
  ['Polícia Científica-GO 2010 (Fundação Universa)', 'https://www.pciconcursos.com.br/provas/download/medico-legista-policia-cientifica-go-fundacao-universa-2010'],
];

const POR_PAGINA = 12;
const LOTE_TEMAS = 30;

function novo() {
  return {
    passo: 1,
    meta: { nome: '', banca: '', orgao: '', cargo: '', ano: '', formato: 'certo_errado' },
    prova: { texto: '', info: '', escaneado: false, lendo: false },
    gabarito: { texto: '', info: '', lendo: false },
    blocosGab: [], blocoGab: 0,
    questoes: [], pagina: 0, separadoPor: null,
    ia: { rodando: false, feito: 0, total: 0, erro: null, controlador: null, blocos: null, achadas: [], truncados: 0 },
    temasIA: { rodando: false, erro: null },
    salvando: null,
  };
}
let imp = novo();
let iaDisponivel = null;
obterIA().then((ia) => { iaDisponivel = Boolean(ia); });

const respostasDoArquivo = () => imp.blocosGab[imp.blocoGab]?.respostas || {};

function aplicarGabarito() {
  const r = respostasDoArquivo();
  for (const q of imp.questoes) if (!q.gabaritoEditado) q.gabarito = r[q.numero] ?? null;
}

function lerGabarito() {
  imp.blocosGab = interpretarGabarito(imp.gabarito.texto);
  // Se houver vários blocos, prefere o do tamanho mais próximo do número de questões encontradas.
  if (imp.blocosGab.length > 1 && imp.questoes.length) {
    let melhor = 0;
    imp.blocosGab.forEach((b, i) => { if (Math.abs(b.total - imp.questoes.length) < Math.abs(imp.blocosGab[melhor].total - imp.questoes.length)) melhor = i; });
    imp.blocoGab = melhor;
  } else if (imp.blocoGab >= imp.blocosGab.length) imp.blocoGab = 0;
  aplicarGabarito();
}

async function carregarArquivo(app, alvo, arquivo) {
  alvo.lendo = true;
  alvo.info = `Lendo ${arquivo.name}…`;
  app.redesenhar();
  try {
    const r = await lerArquivoDeTexto(arquivo, (n, total) => { alvo.info = `Lendo ${arquivo.name}: página ${n} de ${total}…`; const el = document.getElementById(alvo === imp.prova ? 'info-prova' : 'info-gabarito'); if (el) el.textContent = alvo.info; });
    alvo.texto = r.texto;
    alvo.escaneado = r.escaneado;
    alvo.info = `${arquivo.name}: ${r.paginas.length} ${r.paginas.length === 1 ? 'página' : 'páginas'}, ${r.caracteres.toLocaleString('pt-BR')} caracteres.`;
    if (alvo === imp.gabarito) lerGabarito();
  } catch (e) {
    alvo.info = '';
    torrada(e.message, 'erro');
  } finally {
    alvo.lendo = false;
    app.redesenhar();
  }
}

function prepararQuestoes(lista, separadoPor) {
  imp.questoes = lista.map((q) => ({ ...q, importar: true, temas: [], temaDaIA: false, gabarito: null, gabaritoEditado: false }));
  imp.separadoPor = separadoPor;
  imp.pagina = 0;
  lerGabarito();
  imp.passo = 2;
}

function separarSemIA(app) {
  const lista = separarPorNumeracao(imp.prova.texto, { formato: imp.meta.formato });
  if (lista.length < 2) return torrada('Não encontrei uma numeração sequencial de questões neste texto. Tente com a IA ou confira o texto colado.', 'erro');
  prepararQuestoes(lista, 'numeracao');
  app.redesenhar();
  return null;
}

/** Um clique inicia (ou continua) o lote; qualquer erro interrompe, sem repetir sozinho. */
async function separarComIA(app) {
  const ia = imp.ia;
  if (ia.rodando) return;
  if (!ia.blocos) {
    ia.blocos = dividirEmBlocos(imp.prova.texto);
    ia.total = ia.blocos.length;
    ia.feito = 0;
    ia.achadas = [];
    ia.truncados = 0;
  }
  ia.rodando = true;
  ia.erro = null;
  ia.controlador = new AbortController();
  app.redesenhar();
  const fonte = normalizar(imp.prova.texto);
  try {
    while (ia.feito < ia.total) {
      const bloco = ia.blocos[ia.feito];
      const { texto, truncado } = await pedirTexto(promptSeparar(bloco.texto, { formato: imp.meta.formato }), { sinal: ia.controlador.signal });
      const { itens, truncado: cortado } = extrairJSONTolerante(texto);
      if (truncado || cortado) ia.truncados += 1;
      ia.achadas.push(itens.map(validarQuestaoDaIA).filter(Boolean).map((q) => conferirLiteral(q, fonte)));
      ia.feito += 1;
      app.redesenhar();
    }
    const lista = juntarQuestoes(ia.achadas);
    if (!lista.length) throw new Error('A IA não devolveu nenhuma questão válida para este texto.');
    const truncados = ia.truncados;
    prepararQuestoes(lista, 'ia');
    if (truncados) torrada(`${truncados} ${truncados === 1 ? 'resposta da IA veio cortada' : 'respostas da IA vieram cortadas'}: confira se falta alguma questão.`, 'erro');
  } catch (e) {
    ia.erro = e.cancelado ? 'Separação interrompida por você.' : e.message;
  } finally {
    ia.rodando = false;
    ia.controlador = null;
    app.redesenhar();
  }
}

async function sugerirTemas(app) {
  if (imp.temasIA.rodando) return;
  const d = dados(app);
  const folhas = montarArvore(d.disciplinas, d.temas).flatMap((disc) => disc.temas.flatMap((t) => folhasDoTema(t).map((f) => ({ id: f.id, caminho: [disc.nome, f.paiId ? t.titulo : null, f.titulo].filter(Boolean).join(' › ') }))));
  if (!folhas.length) return torrada('Não há edital cadastrado para classificar as questões.', 'erro');
  const ids = new Set(folhas.map((f) => f.id));
  const pendentes = imp.questoes.filter((q) => q.importar && !q.temas.length);
  if (!pendentes.length) return torrada('Todas as questões marcadas já têm tema.');
  imp.temasIA = { rodando: true, erro: null };
  app.redesenhar();
  try {
    for (let i = 0; i < pendentes.length; i += LOTE_TEMAS) {
      const lote = pendentes.slice(i, i + LOTE_TEMAS);
      const { texto } = await pedirTexto(promptTemas(lote, folhas));
      const mapa = validarTemasDaIA(extrairJSONTolerante(texto).itens, ids);
      for (const q of lote) {
        const temas = mapa.get(q.numero);
        if (temas && temas.length && !q.temas.length) { q.temas = temas; q.temaDaIA = true; }
      }
      app.redesenhar();
    }
  } catch (e) {
    imp.temasIA.erro = e.cancelado ? null : e.message;
  } finally {
    imp.temasIA.rodando = false;
    app.redesenhar();
  }
  return null;
}

function trechoOriginal(q) {
  const bruto = imp.prova.texto;
  if (q.posicao != null) return bruto.slice(Math.max(0, q.posicao - 80), q.posicao + q.enunciado.length + 500);
  const palavras = q.enunciado.split(/\s+/).filter(Boolean).slice(0, 7).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (palavras.length < 2) return null;
  let m = null;
  try { m = new RegExp(palavras.join('[\\s\\u00ad-]+'), 'i').exec(bruto); } catch (e) { m = null; }
  if (!m) return null;
  const extra = q.alternativas.reduce((s, a) => s + a.texto.length + 6, 0);
  return bruto.slice(Math.max(0, m.index - 160), m.index + q.enunciado.length + extra + 240);
}

function linhaConferencia(app, d, q) {
  const doArquivo = respostasDoArquivo()[q.numero];
  const opcoes = q.formato === 'certo_errado' ? [['C', 'Certo'], ['E', 'Errado']] : (q.formato === 'multipla_escolha' ? q.alternativas.map((a) => [a.letra, a.letra]) : []);
  const original = trechoOriginal(q);
  const avisos = [];
  if (q.literal === false) avisos.push(h('span', { class: 'pilula critico' }, 'texto difere do original: confira'));
  if (q.gabarito === 'X') avisos.push(h('span', { class: 'pilula alerta' }, 'anulada'));
  else if (!q.gabarito && q.formato !== 'discursiva') avisos.push(h('span', { class: 'pilula alerta' }, 'sem gabarito: fica incompleta'));
  if (q.gabaritoEditado) avisos.push(h('span', { class: 'pilula alerta' }, doArquivo ? `gabarito alterado por você (arquivo: ${doArquivo})` : 'gabarito informado por você'));
  if (q.temaDaIA) avisos.push(h('span', { class: 'pilula alerta' }, 'tema sugerido pela IA'));
  const alternativas = q.formato === 'multipla_escolha' ? h('div', { class: 'pilha-curta' }, q.alternativas.map((a, i) => h('div', { class: 'fila' },
    h('strong', { style: { width: '18px' } }, a.letra),
    h('input', { type: 'text', class: 'cresce', id: `imp-${q.numero}-alt-${i}`, 'aria-label': `Alternativa ${a.letra}`, value: a.texto, oninput: (e) => { a.texto = e.target.value; } })))) : null;
  return h('li', { class: ['conferencia', q.importar ? '' : 'fora'] },
    h('div', { class: 'original' },
      h('span', { class: 'rotulo' }, 'Texto original'),
      original ? h('pre', null, original) : h('p', { class: 'suave pequeno' }, 'Trecho não localizado no texto original. Confira o número e o enunciado com a prova aberta.')),
    h('div', { class: 'pilha-curta' },
      h('div', { class: 'fila' },
        h('label', { class: 'marcar' }, h('input', { type: 'checkbox', id: `imp-${q.numero}-ok`, checked: q.importar, onchange: (e) => { q.importar = e.target.checked; app.redesenhar(); } }), h('span', null, 'Importar')),
        h('label', { class: 'fila' }, h('span', { class: 'rotulo' }, 'Nº'),
          h('input', { type: 'number', id: `imp-${q.numero}-num`, style: { width: '84px' }, min: 1, value: q.numero, onchange: (e) => { const n = Number(e.target.value); if (Number.isInteger(n) && n > 0) { q.numero = n; if (!q.gabaritoEditado) q.gabarito = respostasDoArquivo()[n] ?? null; } app.redesenhar(); } })),
        avisos),
      q.textoBase ? h('details', null, h('summary', { class: 'rotulo' }, `Texto-base (${q.textoBase.length} caracteres)`),
        h('textarea', { id: `imp-${q.numero}-base`, rows: 4, 'aria-label': 'Texto-base', oninput: (e) => { q.textoBase = e.target.value; } }, q.textoBase)) : null,
      h('textarea', { id: `imp-${q.numero}-enun`, rows: Math.min(8, Math.max(2, Math.ceil(q.enunciado.length / 90))), 'aria-label': 'Enunciado', oninput: (e) => { q.enunciado = e.target.value; q.literal = undefined; } }, q.enunciado),
      alternativas,
      h('div', { class: 'fila' },
        q.formato === 'discursiva' ? h('span', { class: 'suave pequeno' }, 'Discursiva: sem gabarito objetivo') : h('label', { class: 'fila' }, h('span', { class: 'rotulo' }, doArquivo && !q.gabaritoEditado ? 'Gabarito (do arquivo)' : 'Gabarito'),
          seletor(`imp-${q.numero}-gab`, [{ valor: '', rotulo: 'Sem gabarito' }, ...opcoes.map(([v, r]) => ({ valor: v, rotulo: r })), { valor: 'X', rotulo: 'Anulada' }], q.gabarito || '',
            (v) => { q.gabarito = v || null; q.gabaritoEditado = (v || null) !== (doArquivo ?? null); app.redesenhar(); })),
        h('span', { class: q.temas.length ? 'pequeno' : 'suave pequeno' }, q.temas.length ? tituloDosTemas(q.temas, d, { max: 2 }) : 'Sem tema'),
        h('button', { class: 'botao pequeno', type: 'button', onclick: async () => { const r = await escolherTemas(app, q.temas); if (r) { q.temas = r; q.temaDaIA = false; app.redesenhar(); } } }, 'Temas'))));
}

async function enviarParaAssets(texto) {
  if (!texto || !texto.trim()) return null;
  try {
    const assets = window.claude?.use ? await window.claude.use('assets') : null;
    if (!assets) return null;
    const r = await assets.upload(new Blob([texto], { type: 'text/plain' }), { type: 'text/plain' });
    return r.id;
  } catch (e) { return null; }
}

async function salvar(app, aoSalvar) {
  const d = dados(app);
  const escolhidas = imp.questoes.filter((q) => q.importar);
  const m = imp.meta;
  if (!m.nome.trim()) return torrada('Dê um nome à prova (passo 1), por exemplo "PC-MA 2018, Médico Legista".', 'erro');
  if (!escolhidas.length) return torrada('Nenhuma questão marcada para importar.', 'erro');
  const numeros = escolhidas.map((q) => q.numero);
  const repetidos = numeros.filter((n, i) => numeros.indexOf(n) !== i);
  if (repetidos.length) return torrada(`Há números repetidos: ${[...new Set(repetidos)].join(', ')}. Corrija antes de salvar.`, 'erro');
  const cadernoId = novoId('c');
  const ano = m.ano === '' ? null : Number(m.ano);
  const docs = [];
  for (const q of escolhidas) {
    const anulada = q.gabarito === 'X';
    const doc = novaQuestao({
      id: novoId('q'), cadernoId, origem: 'prova_real', formato: q.formato,
      textoBase: (q.textoBase || '').trim(), enunciado: (q.enunciado || '').trim(),
      alternativas: q.formato === 'multipla_escolha' ? q.alternativas.filter((a) => a.texto.trim()).map((a) => ({ letra: a.letra, texto: a.texto.trim() })) : [],
      gabarito: anulada ? null : (q.gabarito || null),
      temas: q.temas, banca: m.banca.trim(), orgao: m.orgao.trim(), cargo: m.cargo.trim(), ano, numero: q.numero,
      situacao: anulada ? 'anulada' : (q.gabarito || q.formato === 'discursiva' ? 'aprovada' : 'rascunho'),
    }, app.agora());
    const erros = validarQuestao(doc);
    if (erros.length) return torrada(`Questão ${q.numero}: ${erros.join(' ')}`, 'erro');
    docs.push(doc);
  }
  if (d.cadernos.some((c) => c.nome === m.nome.trim()) && !(await confirmar('Já existe um caderno com esse nome', 'Importar de novo cria outro caderno com as mesmas questões. Quer continuar?', { rotulo: 'Importar assim mesmo' }))) return null;
  imp.salvando = { feito: 0, total: docs.length };
  app.redesenhar();
  try {
    const [provaAssetId, gabaritoAssetId] = [await enviarParaAssets(imp.prova.texto), await enviarParaAssets(imp.gabarito.texto)];
    await app.store.salvarCaderno({
      id: cadernoId, nome: m.nome.trim(), tipo: 'prova', banca: m.banca.trim(), orgao: m.orgao.trim(), cargo: m.cargo.trim(), ano, formato: m.formato,
      total: docs.length, separadoPor: imp.separadoPor, provaAssetId, gabaritoAssetId, criadoEm: app.agora().toISOString(),
    });
    for (const doc of docs) {
      await app.store.salvarQuestao(doc);
      imp.salvando.feito += 1;
      const el = document.getElementById('imp-progresso');
      if (el) el.textContent = `Salvando ${imp.salvando.feito} de ${imp.salvando.total}…`;
    }
    const prontas = docs.filter((x) => x.situacao === 'aprovada').length;
    const nAnuladas = docs.filter((x) => x.situacao === 'anulada').length, nIncompletas = docs.filter((x) => x.situacao === 'rascunho').length;
    torrada(`${docs.length} ${docs.length === 1 ? 'questão salva' : 'questões salvas'}: ${prontas} ${prontas === 1 ? 'pronta' : 'prontas'} para treino, ${nAnuladas} ${nAnuladas === 1 ? 'anulada' : 'anuladas'}, ${nIncompletas} ${nIncompletas === 1 ? 'incompleta' : 'incompletas'}.`);
    imp = novo();
    aoSalvar(cadernoId);
  } catch (e) {
    imp.salvando = null;
    torrada(`A gravação parou: ${e.message} As questões já gravadas estão no Banco.`, 'erro');
    app.redesenhar();
  }
  return null;
}

function cartaoTexto(app, titulo, alvo, idBase, ajuda, aoDigitar) {
  const arquivo = h('input', { type: 'file', id: `${idBase}-arquivo`, accept: '.pdf,.txt,.md,application/pdf,text/plain,text/markdown', hidden: true, onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) carregarArquivo(app, alvo, f); } });
  return h('section', { class: 'cartao pilha-curta' },
    h('div', { class: 'fila entre' }, h('h2', null, titulo),
      h('button', { class: 'botao', type: 'button', disabled: alvo.lendo, onclick: () => arquivo.click() }, 'Enviar PDF ou texto')),
    h('p', { class: 'suave pequeno' }, ajuda),
    h('p', { class: 'pequeno', id: `info-${idBase}`, hidden: !alvo.info }, alvo.info),
    alvo.escaneado ? h('div', { class: 'aviso critico' }, 'Este PDF quase não tem texto: parece escaneado (imagem). O app ainda não faz OCR. Use um PDF com texto selecionável ou cole o texto.') : null,
    h('textarea', { id: `${idBase}-texto`, rows: 6, placeholder: 'Ou cole o texto aqui', 'aria-label': titulo,
      oninput: (e) => { alvo.texto = e.target.value; if (alvo === imp.prova) imp.ia.blocos = null; else lerGabarito(); aoDigitar(); } }, alvo.texto),
    arquivo);
}

function textoDoGabaritoLido() {
  const gab = imp.blocosGab;
  if (!imp.gabarito.texto.trim()) return '';
  if (!gab.length) return 'Não reconheci respostas neste texto. Formatos aceitos: "1 C 2 E", "1-A 2-B" ou uma linha de números seguida de uma linha de respostas.';
  return `Gabarito lido: ${gab.map((b) => `${b.total} respostas (${b.primeiro} a ${b.ultimo}${b.anuladas ? `, ${b.anuladas} ${b.anuladas === 1 ? 'anulada' : 'anuladas'}` : ''})`).join('; ')}.${gab.length > 1 ? ' O arquivo tem mais de uma sequência; você escolhe qual usar na conferência.' : ''}`;
}

function passo1(app) {
  const m = imp.meta;
  const ia = imp.ia;
  const temTexto = () => imp.prova.texto.trim().length > 200;
  const ajudaIA = () => (temTexto()
    ? (() => { const n = dividirEmBlocos(imp.prova.texto).length; return `A IA lê o texto em ${n} ${n === 1 ? 'pedido' : 'pedidos'}, que contam no uso do seu plano Claude. Ela só separa e copia; o que não bater com o original vem marcado para você conferir.`; })()
    : 'Envie ou cole o texto da prova para separar as questões.');
  const rotuloIA = () => (ia.blocos && ia.feito > 0 && ia.feito < ia.total ? `Continuar com a IA (faltam ${ia.total - ia.feito})` : 'Separar com a IA');
  const pAjuda = h('p', { class: 'suave pequeno' }, ajudaIA());
  const resumoGab = h('div', { class: 'aviso info', id: 'resumo-gab', hidden: !imp.gabarito.texto.trim() }, textoDoGabaritoLido());
  const botaoIA = iaDisponivel === false ? null : h('button', { class: 'botao primario', type: 'button', disabled: !temTexto() || ia.rodando || imp.prova.lendo, onclick: () => separarComIA(app) }, rotuloIA());
  const botaoNum = h('button', { class: 'botao', type: 'button', disabled: !temTexto() || ia.rodando || imp.prova.lendo, onclick: () => separarSemIA(app) }, 'Separar pela numeração, sem IA');
  // Enquanto o texto é digitado ou colado, só estes pedaços mudam (a tela não é redesenhada com o campo em foco).
  const aoDigitar = () => {
    pAjuda.textContent = ajudaIA();
    resumoGab.textContent = textoDoGabaritoLido();
    resumoGab.hidden = !imp.gabarito.texto.trim();
    resumoGab.classList.toggle('info', imp.blocosGab.length > 0);
    const travado = !temTexto() || ia.rodando || imp.prova.lendo;
    if (botaoIA) { botaoIA.disabled = travado; botaoIA.textContent = rotuloIA(); }
    botaoNum.disabled = travado;
  };
  resumoGab.classList.toggle('info', imp.blocosGab.length > 0);
  return h('div', { class: 'pilha' },
    h('section', { class: 'cartao pilha' },
      h('div', null, h('h2', null, 'Dados da prova'), h('p', { class: 'suave pequeno' }, 'Valem para todas as questões importadas e aparecem nas estatísticas por banca.')),
      h('div', { class: 'campos' },
        campo('Nome da prova', h('input', { type: 'text', id: 'imp-nome', value: m.nome, placeholder: 'PC-MA 2018, Médico Legista', oninput: (e) => { m.nome = e.target.value; } })),
        campo('Banca', h('input', { type: 'text', id: 'imp-banca', value: m.banca, oninput: (e) => { m.banca = e.target.value; } })),
        campo('Órgão', h('input', { type: 'text', id: 'imp-orgao', value: m.orgao, oninput: (e) => { m.orgao = e.target.value; } })),
        campo('Cargo', h('input', { type: 'text', id: 'imp-cargo', value: m.cargo, oninput: (e) => { m.cargo = e.target.value; } })),
        campo('Ano', h('input', { type: 'number', id: 'imp-ano', value: m.ano, min: 1950, max: 2100, inputmode: 'numeric', oninput: (e) => { m.ano = e.target.value; } })),
        campo('Formato predominante', seletor('imp-formato', [{ valor: 'certo_errado', rotulo: 'Certo ou errado' }, { valor: 'multipla_escolha', rotulo: 'Múltipla escolha' }], m.formato, (v) => { m.formato = v; })))),
    cartaoTexto(app, 'Texto da prova', imp.prova, 'prova', 'Envie o PDF do caderno de prova (até 32 MB) ou cole o texto. O texto é lido no seu navegador.', aoDigitar),
    cartaoTexto(app, 'Gabarito', imp.gabarito, 'gabarito', 'Envie o PDF do gabarito definitivo ou cole as respostas. O gabarito é lido por código, nunca pela IA. Sem gabarito, as questões ficam incompletas.', aoDigitar),
    resumoGab,
    h('section', { class: 'cartao pilha' },
      h('div', null, h('h2', null, 'Separar as questões'), pAjuda),
      ia.rodando ? h('div', { class: 'aviso info' }, h('span', { class: 'cresce' }, `Separando: pedido ${Math.min(ia.total, ia.feito + 1)} de ${ia.total}. ${ia.achadas.flat().length} questões até agora.`),
        h('button', { class: 'botao pequeno', type: 'button', onclick: () => ia.controlador?.abort() }, 'Parar')) : null,
      ia.erro ? h('div', { class: 'aviso critico' }, `${ia.erro}${ia.feito ? ` Feitos ${ia.feito} de ${ia.total} pedidos.` : ''}`) : null,
      h('div', { class: 'fila' }, botaoIA, botaoNum),
      iaDisponivel === false ? h('p', { class: 'suave pequeno' }, 'A IA não está disponível nesta visualização; a separação pela numeração funciona sem ela.') : null,
      h('p', { class: 'suave pequeno' }, 'A separação pela numeração procura 1, 2, 3… no início das linhas. Ela não reconhece texto-base compartilhado entre itens.')),
    h('section', { class: 'cartao pilha-curta' },
      h('h2', null, 'Provas para baixar e importar primeiro'),
      h('p', { class: 'suave pequeno' }, 'O app não baixa nada sozinho. Baixe a prova e o gabarito pelos links e envie os arquivos acima.'),
      h('ul', { style: { margin: 0, 'padding-left': '18px' } }, PROVAS.map(([nome, url]) => h('li', null,
        url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, nome) : `${nome}: sem link; se você conseguir o arquivo, envie por aqui.`)))));
}

function passo2(app, aoSalvar) {
  const d = dados(app);
  const qs = imp.questoes;
  const marcadas = qs.filter((q) => q.importar);
  const conta = (f) => marcadas.filter(f).length;
  const paginas = Math.max(1, Math.ceil(qs.length / POR_PAGINA));
  imp.pagina = Math.min(imp.pagina, paginas - 1);
  const visiveis = qs.slice(imp.pagina * POR_PAGINA, (imp.pagina + 1) * POR_PAGINA);
  const naoLiterais = conta((q) => q.literal === false);
  const semGab = conta((q) => !q.gabarito && q.formato !== 'discursiva');
  const semTema = conta((q) => !q.temas.length);
  const navegacao = () => h('div', { class: 'fila' },
    h('button', { class: 'botao pequeno', type: 'button', disabled: imp.pagina === 0, onclick: () => { imp.pagina -= 1; app.ir('questoes'); } }, '‹ Anteriores'),
    h('span', { class: 'suave pequeno num' }, `Questões ${imp.pagina * POR_PAGINA + 1} a ${Math.min(qs.length, (imp.pagina + 1) * POR_PAGINA)} de ${qs.length}`),
    h('button', { class: 'botao pequeno', type: 'button', disabled: imp.pagina >= paginas - 1, onclick: () => { imp.pagina += 1; app.ir('questoes'); } }, 'Próximas ›'));
  return h('div', { class: 'pilha' },
    h('section', { class: 'cartao pilha' },
      h('div', { class: 'fila entre' },
        h('div', null, h('h2', null, `Conferir: ${imp.meta.nome.trim() || 'prova sem nome'}`),
          h('p', { class: 'suave pequeno' }, `Separadas ${imp.separadoPor === 'ia' ? 'pela IA' : 'pela numeração'}. Compare cada questão com o texto original antes de salvar.`)),
        h('button', { class: 'botao', type: 'button', onclick: () => { imp.passo = 1; app.redesenhar(); } }, 'Voltar aos dados')),
      h('div', { class: 'resumo-dia' },
        h('div', { class: 'medida' }, h('span', { class: 'rot' }, 'Questões'), h('span', { class: 'valor' }, `${marcadas.length} de ${qs.length}`), h('span', { class: 'nota' }, 'marcadas para importar')),
        h('div', { class: 'medida' }, h('span', { class: 'rot' }, 'Com gabarito'), h('span', { class: 'valor' }, String(conta((q) => q.gabarito && q.gabarito !== 'X'))), h('span', { class: 'nota' }, `anuladas: ${conta((q) => q.gabarito === 'X')} · sem gabarito: ${semGab}`)),
        h('div', { class: 'medida' }, h('span', { class: 'rot' }, 'Com tema'), h('span', { class: 'valor' }, String(conta((q) => q.temas.length))), h('span', { class: 'nota' }, `sugeridos pela IA: ${conta((q) => q.temaDaIA)}`))),
      naoLiterais ? h('div', { class: 'aviso critico' }, `${naoLiterais} ${naoLiterais === 1 ? 'questão tem' : 'questões têm'} texto que não bate com o original. Elas estão marcadas na lista: corrija ou desmarque.`) : null,
      !imp.blocosGab.length ? h('div', { class: 'aviso' }, 'Nenhum gabarito foi lido. Sem gabarito as questões entram como incompletas e não vão para o treino. Você pode voltar e enviar o gabarito, ou preencher à mão.') : null,
      imp.blocosGab.length > 1 ? campo('Sequência do gabarito a usar', seletor('imp-bloco', imp.blocosGab.map((b, i) => ({ valor: i, rotulo: `Sequência ${i + 1}: ${b.total} respostas (${b.primeiro} a ${b.ultimo}), começa com ${Object.values(b.respostas).slice(0, 6).join(' ')}` })), imp.blocoGab, (v) => { imp.blocoGab = Number(v); aplicarGabarito(); app.redesenhar(); })) : null,
      imp.temasIA.erro ? h('div', { class: 'aviso critico' }, imp.temasIA.erro) : null,
      h('div', { class: 'fila' },
        iaDisponivel === false ? null : h('button', { class: 'botao', type: 'button', disabled: imp.temasIA.rodando || semTema === 0, onclick: () => sugerirTemas(app) },
          imp.temasIA.rodando ? 'Classificando…' : (semTema ? `Sugerir temas com a IA (${Math.ceil(semTema / LOTE_TEMAS)} ${Math.ceil(semTema / LOTE_TEMAS) === 1 ? 'pedido' : 'pedidos'})` : 'Todas as marcadas têm tema')),
        h('button', { class: 'botao', type: 'button', onclick: async () => { const r = await escolherTemas(app, [], { titulo: 'Temas para as questões marcadas e sem tema' }); if (r && r.length) { for (const q of marcadas) if (!q.temas.length) { q.temas = r; q.temaDaIA = false; } app.redesenhar(); } } }, 'Definir tema das que estão sem'),
        h('button', { class: 'botao', type: 'button', onclick: () => { const todas = marcadas.length === qs.length; for (const q of qs) q.importar = !todas; app.redesenhar(); } }, marcadas.length === qs.length ? 'Desmarcar todas' : 'Marcar todas'))),
    navegacao(),
    h('section', { class: 'cartao justo' }, h('ul', { class: 'lista conferencias' }, visiveis.map((q) => linhaConferencia(app, d, q)))),
    navegacao(),
    h('section', { class: 'cartao fila entre' },
      h('span', { id: 'imp-progresso', class: 'suave pequeno' }, imp.salvando ? `Salvando ${imp.salvando.feito} de ${imp.salvando.total}…` : 'Depois de salvar, as questões com gabarito ficam aprovadas; as anuladas e as sem gabarito não entram no treino.'),
      h('div', { class: 'fila' },
        h('button', { class: 'botao perigo', type: 'button', disabled: Boolean(imp.salvando), onclick: async () => { if (await confirmar('Descartar esta importação?', 'O texto e a conferência feitos até aqui se perdem. Nada foi salvo no banco.', { rotulo: 'Descartar', perigo: true })) { imp = novo(); app.redesenhar(); } } }, 'Descartar'),
        h('button', { class: 'botao grande primario', type: 'button', disabled: Boolean(imp.salvando) || !marcadas.length, onclick: () => salvar(app, aoSalvar) }, `Salvar ${marcadas.length} ${marcadas.length === 1 ? 'questão' : 'questões'}`))));
}

export function render(app, { aoSalvar }) {
  if (!app.store.estado.pronto && !app.store.estado.semBanco) return h('p', { class: 'carregando' }, 'Carregando…');
  if (imp.passo === 2 && imp.questoes.length) return passo2(app, aoSalvar);
  imp.passo = 1;
  return passo1(app);
}

/** Há uma importação em andamento que se perderia ao sair da página? */
export const emAndamento = () => imp.passo === 2 || imp.prova.texto.trim().length > 0;
export { vazio, LETRAS };
