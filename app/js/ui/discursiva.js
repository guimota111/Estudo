// Prova discursiva: tema, cronômetro, limite de linhas e correção por critérios.
// A nota da IA é uma estimativa e aparece sempre com esse aviso.
import { h, vazio, campo, seletor, torrada, confirmar, numeroBR } from './dom.js';
import { dados, escolherTemas, tituloDosTemas } from './comum.js';
import { tentar } from './acoes.js';
import { pedirTexto, obterIA } from './ia.js';
import { trechosDosTemas } from './gerar.js';
import { contarLinhas, cortarNoLimite, promptCorrigirDiscursiva, validarCorrecaoDaIA, notaDaCorrecao } from '../core/discursiva.js';
import { extrairObjetoJSON } from '../core/geracao.js';
import { fecharSessao, novoId } from '../core/sessao.js';
import { dataBR, duracaoBR, diaSP, paraData, MS_MIN } from '../core/tempo.js';

const ui = { tema: '', temaIds: [], minutos: null, vendo: null, corrigindo: false, erro: null, relogio: null, gravacao: null, texto: null };
let iaDisponivel = null;
obterIA().then((ia) => { iaDisponivel = Boolean(ia); });

const restante = (r, agora) => r.minutos - (paraData(agora).getTime() - paraData(r.inicio).getTime()) / MS_MIN;
function relogioTexto(min) {
  const seg = Math.round(Math.abs(min) * 60);
  return `${min < 0 ? '+' : ''}${Math.floor(seg / 60)}:${String(seg % 60).padStart(2, '0')}`;
}

function ligarRelogio(app) {
  if (ui.relogio) return;
  ui.relogio = setInterval(() => {
    const r = app.store.rascunhoDiscursiva();
    const el = document.getElementById('disc-tempo');
    if (!r) { clearInterval(ui.relogio); ui.relogio = null; return; }
    if (el) { const min = restante(r, app.agora()); el.textContent = relogioTexto(min); el.classList.toggle('estourado', min < 0); }
  }, 1000);
}

/** Guarda o texto no banco quando você para de digitar (uma gravação por pausa). */
function agendarGravacao(app, imediato = false) {
  clearTimeout(ui.gravacao);
  const gravar = () => {
    const r = app.store.rascunhoDiscursiva();
    if (!r || ui.texto == null || ui.texto === r.texto) return;
    app.store.salvarRascunhoDiscursiva({ ...r, texto: ui.texto, atualizadoEm: app.agora().toISOString() }).catch((e) => torrada(e.message, 'erro'));
  };
  if (imediato) gravar(); else ui.gravacao = setTimeout(gravar, 4000);
}

async function comecar(app) {
  const d = dados(app);
  if (!ui.tema.trim()) return torrada('Escreva o tema ou a proposta da redação.', 'erro');
  const minutos = Number(ui.minutos ?? d.cfg.discursiva.minutos);
  if (!(minutos >= 5 && minutos <= 300)) return torrada('O tempo precisa estar entre 5 e 300 minutos.', 'erro');
  ui.texto = '';
  ui.vendo = null;
  return tentar(() => app.store.salvarRascunhoDiscursiva({ id: novoId('disc'), tema: ui.tema.trim(), temaIds: ui.temaIds, inicio: app.agora().toISOString(), minutos, texto: '' }));
}

async function concluir(app) {
  const d = dados(app);
  const r = app.store.rascunhoDiscursiva();
  const texto = (ui.texto ?? r.texto ?? '').trim();
  if (texto.length < 50) return torrada('O texto está curto demais para concluir. Escreva mais ou descarte.', 'erro');
  const cpl = d.cfg.discursiva.caracteresPorLinha;
  const agora = app.agora();
  const decorrido = Math.min((paraData(agora).getTime() - paraData(r.inicio).getTime()) / MS_MIN, r.minutos * 1.5);
  const corte = cortarNoLimite(texto, d.cfg.discursiva.linhas, cpl);
  const doc = {
    id: r.id, tema: r.tema, temaIds: r.temaIds || [], inicio: r.inicio, fim: agora.toISOString(), dia: diaSP(r.inicio),
    minutosPrevistos: r.minutos, minutos: Math.round(decorrido * 10) / 10,
    texto, linhas: contarLinhas(texto, cpl), linhasAvaliadas: contarLinhas(corte.dentro, cpl), limiteDeLinhas: d.cfg.discursiva.linhas, caracteresPorLinha: cpl,
    correcaoIA: null, minhaCorrecao: null,
  };
  clearTimeout(ui.gravacao);
  await tentar(async () => {
    await app.store.salvarDiscursiva(doc);
    if (!d.cronometro && doc.minutos >= 0.5) {
      await app.store.salvarSessao(fecharSessao({
        id: novoId('s'), tipo: 'discursiva', temaIds: doc.temaIds, material: '', notas: `Discursiva: ${doc.linhas} linhas`,
        segmentos: [{ inicio: r.inicio, fim: new Date(paraData(r.inicio).getTime() + doc.minutos * MS_MIN).toISOString() }], minutosRecuperacao: 0, origem: 'discursiva', discursivaId: doc.id,
      }, agora));
    }
    ui.vendo = doc.id;
    ui.texto = null;
    await app.store.apagarRascunhoDiscursiva();
  }, 'Texto guardado.');
  return app.redesenhar();
}

async function pedirEstimativa(app, doc) {
  if (ui.corrigindo) return;
  const d = dados(app);
  ui.corrigindo = true;
  ui.erro = null;
  app.redesenhar();
  try {
    const corte = cortarNoLimite(doc.texto, doc.limiteDeLinhas, doc.caracteresPorLinha);
    const { trechos } = (doc.temaIds || []).length ? await trechosDosTemas(app, d, doc.temaIds.slice(0, 2), 8000) : { trechos: [] };
    const { texto } = await pedirTexto(promptCorrigirDiscursiva({ tema: doc.tema, texto: corte.dentro, cfgDisc: d.cfg.discursiva, trechos }));
    const c = validarCorrecaoDaIA(extrairObjetoJSON(texto), corte.dentro, d.cfg.discursiva, trechos);
    if (!c) throw new Error('A IA não devolveu a correção no formato esperado. Tente de novo.');
    const nota = notaDaCorrecao(c, doc.linhasAvaliadas, d.cfg.discursiva);
    const atual = app.store.discursivas().find((x) => x.id === doc.id) || doc;
    await app.store.salvarDiscursiva({ ...atual, correcaoIA: { ...c, nota: nota.nota, conteudoNota: nota.conteudo, desconto: nota.desconto, eliminado: nota.eliminado, comMaterial: trechos.length > 0, em: app.agora().toISOString() } });
  } catch (e) {
    ui.erro = e.cancelado ? null : e.message;
  } finally {
    ui.corrigindo = false;
    app.redesenhar();
  }
}

function vistaEscrevendo(app, d, r) {
  ligarRelogio(app);
  if (ui.texto == null) ui.texto = r.texto || '';
  const cfg = d.cfg.discursiva;
  const contador = h('strong', { class: 'num' });
  const aviso = h('span', { class: 'suave pequeno' });
  const atualizar = () => {
    const n = contarLinhas(ui.texto, cfg.caracteresPorLinha);
    contador.textContent = `${n} de ${cfg.linhas} linhas`;
    contador.classList.toggle('estourado', n > cfg.linhas);
    aviso.textContent = n > cfg.linhas ? `O que passa de ${cfg.linhas} linhas é desconsiderado na correção.` : `Estimativa: ${cfg.caracteresPorLinha} caracteres por linha manuscrita.`;
  };
  atualizar();
  const area = h('textarea', { id: 'disc-texto', class: 'folha', rows: 20, spellcheck: 'true', placeholder: 'Escreva o texto definitivo aqui.',
    oninput: (e) => { ui.texto = e.target.value; atualizar(); agendarGravacao(app); }, onblur: () => agendarGravacao(app, true) }, ui.texto);
  return h('div', { class: 'pilha' },
    h('section', { class: 'cartao fila entre' },
      h('div', null, h('strong', { class: 'relogio-simulado mono', id: 'disc-tempo', role: 'timer' }, relogioTexto(restante(r, app.agora()))),
        h('div', { class: 'suave pequeno' }, `Tempo sugerido: ${duracaoBR(r.minutos)}. O texto é guardado enquanto você escreve.`)),
      h('div', { class: 'fila' },
        h('button', { class: 'botao perigo', type: 'button', onclick: async () => { if (await confirmar('Descartar o texto?', 'O que você escreveu nesta tentativa será apagado.', { rotulo: 'Descartar', perigo: true })) { clearTimeout(ui.gravacao); ui.texto = null; tentar(() => app.store.apagarRascunhoDiscursiva()); } } }, 'Descartar'),
        h('button', { class: 'botao grande primario', type: 'button', onclick: () => concluir(app) }, 'Concluir'))),
    h('section', { class: 'cartao pilha' },
      h('div', { class: 'pilha-curta' }, h('span', { class: 'rotulo' }, 'Tema'), h('p', { class: 'texto-questao enunciado' }, r.tema)),
      area,
      h('div', { class: 'fila entre' }, contador, aviso)));
}

function vistaResultado(app, d, doc) {
  const cfg = d.cfg.discursiva;
  const corte = cortarNoLimite(doc.texto, doc.limiteDeLinhas, doc.caracteresPorLinha);
  const c = doc.correcaoIA;
  const minha = doc.minhaCorrecao || { criterios: {}, erros: '' };
  const entradas = {};
  const totalMinha = h('strong', { class: 'num' });
  const calcular = () => {
    const criterios = Object.fromEntries(cfg.criterios.map((k) => [k.id, entradas[k.id].value === '' ? 0 : Number(entradas[k.id].value)]));
    const erros = entradas.erros.value === '' ? 0 : Number(entradas.erros.value);
    const n = notaDaCorrecao({ criterios, erros }, doc.linhasAvaliadas, cfg);
    totalMinha.textContent = `${numeroBR(n.nota, 2)} (conteúdo ${numeroBR(n.conteudo, 1)} − desconto ${numeroBR(n.desconto, 2)})`;
    return { criterios, erros, nota: n.nota };
  };
  const formMinha = h('div', { class: 'campos' }, ...cfg.criterios.map((k) => {
    entradas[k.id] = h('input', { type: 'number', id: `minha-${k.id}`, min: 0, max: k.max, step: 0.1, inputmode: 'decimal', value: minha.criterios?.[k.id] ?? '', oninput: calcular });
    return campo(`${k.nome} (0 a ${k.max})`, entradas[k.id]);
  }), (() => { entradas.erros = h('input', { type: 'number', id: 'minha-erros', min: 0, step: 1, inputmode: 'numeric', value: minha.erros ?? '', oninput: calcular }); return campo('Erros de português', entradas.erros); })());
  calcular();

  const partes = [
    h('div', { class: 'fila entre' }, h('h2', null, `Discursiva de ${dataBR(doc.dia, true)}`), h('button', { class: 'botao', type: 'button', onclick: () => { ui.vendo = null; ui.erro = null; app.redesenhar(); } }, 'Fechar')),
    h('section', { class: 'cartao pilha' },
      h('div', { class: 'pilha-curta' }, h('span', { class: 'rotulo' }, 'Tema'), h('p', { class: 'texto-questao' }, doc.tema)),
      h('div', { class: 'suave pequeno' }, `${doc.linhas} linhas estimadas (limite ${doc.limiteDeLinhas}) · ${duracaoBR(doc.minutos)} de ${duracaoBR(doc.minutosPrevistos)} · ${tituloDosTemas(doc.temaIds, d)}`),
      h('p', { class: 'texto-questao folha-lida' }, corte.dentro),
      corte.fora ? h('div', { class: 'pilha-curta' }, h('span', { class: 'pilula alerta' }, `passou de ${doc.limiteDeLinhas} linhas: desconsiderado`), h('p', { class: 'texto-questao suave' }, corte.fora)) : null),
  ];
  const ia = [h('div', { class: 'fila entre' }, h('h2', null, 'Estimativa da IA'),
    iaDisponivel === false ? null : h('button', { class: 'botao', type: 'button', disabled: ui.corrigindo, onclick: () => pedirEstimativa(app, doc) }, ui.corrigindo ? 'Corrigindo…' : (c ? 'Pedir outra estimativa (1 pedido)' : 'Pedir estimativa à IA (1 pedido)')))];
  if (ui.erro) ia.push(h('div', { class: 'aviso critico' }, ui.erro));
  if (!c) ia.push(h('p', { class: 'suave' }, iaDisponivel === false ? 'A IA não está disponível nesta visualização. Use a sua correção abaixo.' : 'Ainda sem estimativa. A IA avalia pelos quatro critérios do edital e lista os erros de português que encontrar no texto.'));
  else {
    ia.push(
      h('div', { class: ['resultado', c.eliminado ? 'critico' : 'ok'] }, h('strong', null, `Estimativa: ${numeroBR(c.nota, 2)} de ${cfg.notaMaxima}`),
        h('span', null, `conteúdo ${numeroBR(c.conteudoNota, 1)} − (${c.erros.length} erros ÷ ${doc.linhasAvaliadas} linhas) × ${cfg.descontoPorErro} = ${numeroBR(c.nota, 2)}`),
        h('span', { class: 'suave' }, c.eliminado ? `abaixo do mínimo de ${cfg.minimo}` : `mínimo ${cfg.minimo}`)),
      h('div', { class: 'aviso' }, 'Isto é uma estimativa feita por IA, não uma nota de banca. Ela pode errar para mais ou para menos, e não substitui uma correção humana. Use para achar pontos a melhorar.'),
      h('div', { class: 'rolagem' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Critério'), h('th', { class: 'n' }, 'Nota'), h('th', null, 'Comentário'))),
        h('tbody', null, cfg.criterios.map((k) => h('tr', null, h('td', null, k.nome), h('td', { class: 'n' }, `${numeroBR(c.criterios[k.id] ?? 0, 1)} de ${k.max}`), h('td', null, c.comentarios?.[k.id] || '')))))),
      h('div', { class: 'pilha-curta' }, h('h3', null, `Erros de português apontados (${c.erros.length})`),
        c.erros.length ? h('ul', { class: 'lista-simples' }, c.erros.map((e) => h('li', null, h('mark', null, e.trecho), e.tipo ? ` (${e.tipo})` : '', e.correcao ? ` → ${e.correcao}` : ''))) : h('p', { class: 'suave' }, 'Nenhum erro apontado.'),
        h('p', { class: 'suave pequeno' }, `Só contam os erros cujo trecho existe, palavra por palavra, no seu texto (conferido por código).${c.errosDescartados ? ` ${c.errosDescartados} apontados pela IA foram descartados por não baterem com o texto.` : ''}`)),
      c.conteudo.length ? h('div', { class: 'pilha-curta' }, h('h3', null, 'Pontos que o seu material contradiz'),
        h('ul', { class: 'lista-simples' }, c.conteudo.map((x) => h('li', null, h('strong', null, x.afirmacao), x.problema ? ` ${x.problema}` : '', x.citacao ? h('blockquote', { class: 'citacao' }, x.citacao, x.citacaoConferida ? null : h('span', { class: 'pilula alerta' }, 'citação não encontrada no material')) : null)))) : h('p', { class: 'suave pequeno' }, c.comMaterial ? 'A IA não apontou afirmações contrárias ao material ligado ao tema.' : 'Sem material ligado ao tema: a exatidão técnica do texto não foi conferida.'),
      c.melhorar.length ? h('div', { class: 'pilha-curta' }, h('h3', null, 'O que melhorar'), h('ul', { class: 'lista-simples' }, c.melhorar.map((x) => h('li', null, x)))) : null,
      c.pontosFortes.length ? h('div', { class: 'pilha-curta' }, h('h3', null, 'Pontos fortes'), h('ul', { class: 'lista-simples' }, c.pontosFortes.map((x) => h('li', null, x)))) : null);
  }
  partes.push(h('section', { class: 'cartao pilha' }, ia));
  partes.push(h('section', { class: 'cartao pilha' },
    h('div', null, h('h2', null, 'Minha correção'), h('p', { class: 'suave pequeno' }, `Nota = soma dos critérios − (erros ÷ ${doc.linhasAvaliadas} linhas) × ${cfg.descontoPorErro}. Abaixo de ${cfg.minimo}, eliminaria.`)),
    formMinha,
    h('div', { class: 'fila entre' }, h('span', null, 'Minha nota: ', totalMinha),
      h('button', { class: 'botao primario', type: 'button', onclick: () => {
        for (const k of cfg.criterios) { const v = Number(entradas[k.id].value || 0); if (!(v >= 0 && v <= k.max)) return torrada(`"${k.nome}" vai de 0 a ${k.max}.`, 'erro'); }
        const m = calcular();
        return tentar(() => app.store.salvarDiscursiva({ ...doc, minhaCorrecao: { ...m, em: app.agora().toISOString() } }), 'Sua correção foi guardada.');
      } }, 'Guardar minha correção'))));
  return h('div', { class: 'pilha' }, partes);
}

function vistaInicio(app, d) {
  const cfg = d.cfg.discursiva;
  const feitas = app.store.discursivas().sort((a, b) => (a.inicio < b.inicio ? 1 : -1));
  const doBanco = d.questoes.filter((q) => q.formato === 'discursiva' && q.situacao === 'aprovada');
  const area = h('textarea', { id: 'disc-tema', rows: 3, placeholder: 'Cole a proposta de uma prova ou escreva o tema.', oninput: (e) => { ui.tema = e.target.value; } }, ui.tema);
  return h('div', { class: 'pilha' },
    h('section', { class: 'cartao pilha' },
      h('div', null, h('h2', null, 'Nova discursiva'),
        h('p', { class: 'suave pequeno' }, `Texto dissertativo de até ${cfg.linhas} linhas, nota de 0 a ${cfg.notaMaxima} e mínimo de ${cfg.minimo}. Critérios: ${cfg.criterios.map((k) => `${k.nome.toLowerCase()} (${k.max})`).join(', ')}.`)),
      campo('Tema ou proposta', area),
      h('div', { class: 'fila' },
        h('button', { class: 'botao pequeno', type: 'button', onclick: async () => { const r = await escolherTemas(app, ui.temaIds, { titulo: 'Tema do edital para a discursiva' }); if (r) { ui.temaIds = r; if (!ui.tema.trim() && r.length) { ui.tema = `Disserte sobre: ${d.temaPorId.get(r[0])?.titulo || ''}.`; } app.redesenhar(); } } }, 'Ligar a um tema do edital'),
        h('span', { class: ui.temaIds.length ? 'pequeno' : 'suave pequeno' }, ui.temaIds.length ? tituloDosTemas(ui.temaIds, d, { max: 2 }) : 'Sem tema do edital'),
        doBanco.length ? seletor('disc-banco', [{ valor: '', rotulo: 'Usar uma discursiva do banco…' }, ...doBanco.map((q) => ({ valor: q.id, rotulo: q.enunciado.slice(0, 70) }))], '', (v) => { const q = doBanco.find((x) => x.id === v); if (q) { ui.tema = [q.textoBase, q.enunciado].filter(Boolean).join('\n'); ui.temaIds = q.temas || []; app.redesenhar(); } }) : null),
      h('div', { class: 'campos' }, campo('Tempo (min)', h('input', { type: 'number', id: 'disc-min', min: 5, max: 300, inputmode: 'numeric', value: ui.minutos ?? cfg.minutos, oninput: (e) => { ui.minutos = e.target.value; } }), 'O edital de 2014 não separa o tempo da discursiva; ajuste como quiser.')),
      h('div', null, h('button', { class: 'botao grande primario', type: 'button', disabled: !app.store.podeGravar(), onclick: () => comecar(app) }, 'Começar a escrever'))),
    feitas.length ? h('section', { class: 'cartao pilha-curta' }, h('h2', null, 'Discursivas feitas'),
      h('div', { class: 'rolagem' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Dia'), h('th', null, 'Tema'), h('th', { class: 'n' }, 'Linhas'), h('th', { class: 'n' }, 'Estimativa da IA'), h('th', { class: 'n' }, 'Minha nota'), h('th', null, ''))),
        h('tbody', null, feitas.map((x) => h('tr', null, h('td', null, dataBR(x.dia, true)), h('td', null, x.tema.length > 80 ? `${x.tema.slice(0, 80)}…` : x.tema), h('td', { class: 'n' }, String(x.linhas)),
          h('td', { class: 'n' }, x.correcaoIA ? numeroBR(x.correcaoIA.nota, 1) : 'sem estimativa'), h('td', { class: 'n' }, x.minhaCorrecao ? numeroBR(x.minhaCorrecao.nota, 1) : 'sem nota'),
          h('td', null, h('div', { class: 'fila' }, h('button', { class: 'botao pequeno', type: 'button', onclick: () => { ui.vendo = x.id; app.ir('questoes'); } }, 'Ver'),
            h('button', { class: 'botao pequeno perigo', type: 'button', onclick: async () => { if (await confirmar('Apagar esta discursiva?', 'O texto e as correções serão apagados. O tempo registrado continua nas estatísticas.', { rotulo: 'Apagar', perigo: true })) tentar(() => app.store.apagarDiscursiva(x.id)); } }, 'Apagar'))))))))) : vazio('Nenhuma discursiva feita', 'Os textos concluídos ficam aqui, com a estimativa da IA e a sua correção.'));
}

export function render(app) {
  const d = dados(app);
  const r = app.store.rascunhoDiscursiva();
  if (r) return vistaEscrevendo(app, d, r);
  const doc = ui.vendo ? app.store.discursivas().find((x) => x.id === ui.vendo) : null;
  if (doc) return vistaResultado(app, d, doc);
  return vistaInicio(app, d);
}
