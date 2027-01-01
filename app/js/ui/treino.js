// Treino com questões: feedback imediato, confiança antes do gabarito, motivo do erro,
// questão errada de volta na mesma sessão. O estado fica em config/treino (sobrevive a fechar a página).
import { h, vazio, campo, seletor, torrada, confirmar, abrirDialogo } from './dom.js';
import { dados, escolherTemas, tituloDosTemas, pilulaEstado } from './comum.js';
import { tentar } from './acoes.js';
import { montarFila, novoTreino, responder, definirMotivo, proxima, terminou, resumoDoTreino, aplicarTreinoAosTemas, tentativasDoTreino, segmentosDoTreino } from '../core/treino.js';
import { treinavel, corrigir, registrarTentativaNaQuestao, marcarQuestao, alertaLegislacao, questoesParaRefazer, ROTULO_ORIGEM, ROTULO_CONFIANCA, ROTULO_MOTIVO, MOTIVOS, CONFIANCAS, ORIGENS } from '../core/questoes.js';
import { promptExplicacao } from '../core/importacao.js';
import { fecharSessao, novoId } from '../core/sessao.js';
import { duracaoMin, dataBR } from '../core/tempo.js';
import { ROTULO_ESTADO } from '../core/estados.js';
import { pedirTexto, obterIA } from './ia.js';
import { adicionarPar } from '../core/geracao.js';

export const filtro = { origem: '', disciplinaId: '', cadernoId: '', temaIds: [], quantidade: 10, soVencidas: false };
const ui = { resposta: null, ultimoResumo: null, explicando: false, ocupado: false };
let iaDisponivel = null;
obterIA().then((ia) => { iaDisponivel = Boolean(ia); });

export function seloOrigem(q) {
  return h('span', { class: ['pilula', q.origem === 'ia' ? 'alerta' : ''] }, ROTULO_ORIGEM[q.origem] || q.origem);
}

function filtrar(d) {
  return d.questoes.filter((q) => {
    if (!treinavel(q)) return false;
    if (filtro.origem && q.origem !== filtro.origem) return false;
    if (filtro.cadernoId && q.cadernoId !== filtro.cadernoId) return false;
    if (filtro.temaIds.length && !(q.temas || []).some((t) => filtro.temaIds.includes(t))) return false;
    if (filtro.disciplinaId && !(q.temas || []).some((t) => d.temaPorId.get(t)?.disciplinaId === filtro.disciplinaId)) return false;
    return true;
  });
}

async function comecar(app) {
  const d = dados(app);
  if (d.treino) return;
  if (d.simulado) return torrada('Há um simulado em andamento. Entregue a prova antes de começar um treino.', 'erro');
  const fila = montarFila(filtrar(d), { quantidade: filtro.quantidade, hoje: d.hoje, temaPorId: d.temaPorId, discPorId: d.discPorId, soVencidas: filtro.soVencidas });
  if (!fila.length) return torrada('Nenhuma questão combina com os filtros.', 'erro');
  ui.resposta = null;
  ui.ultimoResumo = null;
  await tentar(() => app.store.salvarTreino({ ...novoTreino({ id: novoId('tr'), fila, modo: filtro.soVencidas ? 'erros' : 'treino' }, app.agora()), gravadas: 0 }));
}

/** Grava as tentativas ainda não gravadas e devolve o treino com o contador atualizado. */
async function gravarTentativas(app, treino, d) {
  const novas = tentativasDoTreino(treino, d.questaoPorId, treino.gravadas || 0);
  if (!novas.length) return treino;
  await app.store.registrarTentativas(novas);
  return { ...treino, gravadas: treino.respostas.length };
}

async function enviarResposta(app, resposta, confianca) {
  if (ui.ocupado) return;
  ui.ocupado = true;
  try {
    const d = dados(app);
    const t = d.treino;
    const q = d.questaoPorId.get(t.atual);
    if (!q || t.respondida) return;
    const { acertou, branco } = corrigir(q, resposta);
    const novo = responder(t, { resposta, acertou, branco, confianca }, app.agora(), d.cfg);
    const primeira = novo.respostas.at(-1).tentativa === 1;
    await tentar(async () => {
      if (primeira) await app.store.salvarQuestao(registrarTentativaNaQuestao(q, { acertou, branco, confianca }, app.agora(), d.cfg).questao);
      await app.store.salvarTreino(novo);
    });
    ui.resposta = null;
  } finally { ui.ocupado = false; }
}

async function escolherMotivo(app, motivo) {
  const d = dados(app);
  const t = definirMotivo(d.treino, motivo);
  const ultima = t.respostas.at(-1);
  const q = d.questaoPorId.get(ultima.qid);
  await tentar(async () => {
    await app.store.salvarTreino(t);
    if (q && !ultima.repeticao && q.resumo?.ultima) await app.store.salvarQuestao({ ...q, resumo: { ...q.resumo, ultima: { ...q.resumo.ultima, motivo } } });
  });
}

async function avancar(app) {
  if (ui.ocupado) return;
  ui.ocupado = true;
  try {
    const d = dados(app);
    await tentar(async () => {
      const t = await gravarTentativas(app, d.treino, d);
      if (terminou(t)) await encerrar(app, t);
      else await app.store.salvarTreino(proxima(t));
    });
  } finally { ui.ocupado = false; }
}

/** Fim do treino: tentativas, temas, sessão de estudo e resumo. */
async function encerrar(app, treinoAtual = null) {
  const d = dados(app);
  let t = treinoAtual || d.treino;
  if (!t) return;
  t = await gravarTentativas(app, t, d);
  const resumo = resumoDoTreino(t, d.questaoPorId, d.cfg);
  let mudados = [];
  if (resumo.total > 0) {
    mudados = aplicarTreinoAosTemas(resumo, d.temas, resumo.fim, d.cfg);
    for (const tema of mudados) await app.store.salvarTema(tema);
    // O tempo do treino vira uma sessão de questões, a menos que o cronômetro já esteja contando.
    if (!d.cronometro) {
      const segmentos = segmentosDoTreino(t);
      if (duracaoMin(segmentos) >= 0.5) {
        await app.store.salvarSessao(fecharSessao({
          id: novoId('s'), tipo: t.modo === 'erros' ? 'revisao' : 'questoes', temaIds: [...resumo.porTema.keys()], material: '',
          notas: `Treino: ${resumo.acertos} de ${resumo.total} na primeira tentativa`, segmentos, minutosRecuperacao: 0, origem: 'treino', treinoId: t.id,
        }, app.agora()));
      }
    }
  }
  // O resumo é preenchido antes de o treino sair do banco, para a tela já redesenhar com ele.
  ui.ultimoResumo = { resumo, temas: mudados.map((m) => ({ titulo: m.titulo, estado: m.estado, venceEm: m.venceEm, antes: d.temaPorId.get(m.id)?.estado || 'nao_visto' })), comCronometro: Boolean(d.cronometro) };
  await app.store.apagarTreino();
  app.redesenhar();
}

async function pedirExplicacao(app, q) {
  if (ui.explicando) return;
  ui.explicando = true;
  app.redesenhar();
  try {
    const { texto, truncado } = await pedirTexto(promptExplicacao(q));
    await app.store.salvarQuestao({ ...dados(app).questaoPorId.get(q.id), explicacao: texto.trim() + (truncado ? ' […]' : ''), explicacaoPorIA: true });
  } catch (e) {
    if (!e.cancelado) torrada(e.message, 'erro');
  } finally {
    ui.explicando = false;
    app.redesenhar();
  }
}

async function escreverExplicacao(app, q) {
  const area = h('textarea', { id: 'explicacao-propria', rows: 6 }, q.explicacaoPorIA ? '' : (q.explicacao || ''));
  await abrirDialogo({
    titulo: 'Explicação',
    corpo: [campo('Por que o gabarito é esse', area, 'Explique cada alternativa ou o trecho que decide o item.')],
    acoes: [{ rotulo: 'Cancelar', valor: null }, { rotulo: 'Salvar', classe: 'primario', aoClicar: async () => {
      await app.store.salvarQuestao({ ...dados(app).questaoPorId.get(q.id), explicacao: area.value.trim(), explicacaoPorIA: false });
    } }],
  });
}

function textoDoGabarito(q) {
  if (q.formato === 'certo_errado') return q.gabarito === 'C' ? 'Certo' : 'Errado';
  const alt = (q.alternativas || []).find((a) => a.letra === q.gabarito);
  return alt ? `${q.gabarito}) ${alt.texto}` : q.gabarito;
}

function cartaoPergunta(app, d, t, q) {
  const respondidas = new Set(t.respostas.map((r) => r.qid)).size;
  const numero = t.respondida || t.tentativas[q.id] ? respondidas : respondidas + 1;
  const paraRefazer = t.fila.filter((id) => t.tentativas[id]).length;
  const ctx = { temaPorId: d.temaPorId, discPorId: d.discPorId, anoAtual: Number(d.hoje.slice(0, 4)) };
  const cabecalho = h('div', { class: 'fila entre' },
    h('div', { class: 'fila' }, seloOrigem(q),
      h('span', { class: 'suave pequeno' }, [q.banca, q.orgao, q.ano, q.numero != null ? `questão ${q.numero}` : null].filter(Boolean).join(' · ')),
      (t.tentativas[q.id] || 0) > (t.respondida ? 1 : 0) ? h('span', { class: 'pilula alerta' }, 'de volta') : null),
    h('span', { class: 'suave pequeno num' }, `${Math.min(t.total, numero)} de ${t.total}${paraRefazer ? ` · ${paraRefazer} para refazer` : ''}`));
  const corpo = [
    cabecalho,
    h('div', { class: 'suave pequeno' }, tituloDosTemas(q.temas, d)),
    alertaLegislacao(q, ctx) ? h('div', { class: 'aviso' }, 'Prova antiga de direito: conferir a legislação atual antes de confiar no gabarito.') : null,
    q.textoBase ? h('details', { class: 'texto-base', open: q.textoBase.length < 900 }, h('summary', null, 'Texto-base'), h('p', { class: 'texto-questao' }, q.textoBase)) : null,
    h('p', { class: 'texto-questao enunciado' }, q.enunciado),
  ];

  if (!t.respondida) {
    const opcoes = h('div', { class: 'opcoes-resposta', role: 'radiogroup', 'aria-label': 'Sua resposta' });
    const lista = q.formato === 'certo_errado'
      ? [{ v: 'C', rotulo: 'Certo', texto: '' }, { v: 'E', rotulo: 'Errado', texto: '' }]
      : (q.alternativas || []).map((a) => ({ v: a.letra, rotulo: a.letra, texto: a.texto }));
    if (q.formato === 'certo_errado') opcoes.classList.add('duas');
    const confianca = h('div', { class: 'pilha-curta', hidden: !ui.resposta },
      h('span', { class: 'rotulo' }, 'Qual a sua confiança? Tocar responde.'),
      h('div', { class: 'fila' }, CONFIANCAS.map((c) => h('button', { class: 'botao grande', type: 'button', onclick: () => enviarResposta(app, ui.resposta, c) }, ROTULO_CONFIANCA[c]))));
    for (const o of lista) {
      opcoes.append(h('button', {
        class: 'opcao-resposta', type: 'button', role: 'radio', 'aria-checked': String(ui.resposta === o.v),
        onclick: (e) => {
          ui.resposta = o.v;
          for (const b of opcoes.children) b.setAttribute('aria-checked', 'false');
          e.currentTarget.setAttribute('aria-checked', 'true');
          confianca.hidden = false;
        },
      }, h('strong', null, o.rotulo), o.texto ? h('span', null, o.texto) : null));
    }
    corpo.push(opcoes, confianca,
      h('div', { class: 'fila entre' },
        h('button', { class: 'botao', type: 'button', onclick: () => enviarResposta(app, null, null) }, 'Deixar em branco'),
        h('button', { class: 'botao fantasma', type: 'button', onclick: async () => {
          if (await confirmar('Encerrar o treino?', 'As respostas dadas até aqui ficam registradas.', { rotulo: 'Encerrar' })) tentar(() => encerrar(app));
        } }, 'Encerrar treino')));
    return h('section', { class: 'cartao pilha' }, corpo);
  }

  // Depois da resposta: gabarito, explicação e motivo do erro.
  const r = t.respostas.at(-1);
  const veredito = r.branco ? ['Em branco', 'alerta'] : (r.acertou ? ['Acertou', 'ok'] : ['Errou', 'critico']);
  const fim = terminou(t);
  const precisaMotivo = !r.acertou && !r.branco && !r.motivo;
  corpo.push(
    h('div', { class: ['resultado', veredito[1]] },
      h('strong', null, veredito[0]),
      h('span', null, `Gabarito: ${textoDoGabarito(q)}`),
      r.branco ? null : h('span', { class: 'suave' }, `Sua resposta: ${q.formato === 'certo_errado' ? (r.resposta === 'C' ? 'Certo' : 'Errado') : r.resposta}, com ${ROTULO_CONFIANCA[r.confianca].toLowerCase()}`)),
    h('div', { class: 'pilha-curta' },
      h('div', { class: 'fila' }, h('h3', null, 'Explicação'), q.explicacao && q.explicacaoPorIA ? h('span', { class: 'pilula alerta' }, 'explicação por IA') : null),
      q.explicacao
        ? h('p', { class: 'texto-questao' }, q.explicacao)
        : h('p', { class: 'suave' }, ui.explicando ? 'Pedindo a explicação à IA…' : 'Esta questão ainda não tem explicação.'),
      q.explicacao && q.explicacaoPorIA ? h('p', { class: 'suave pequeno' }, 'A IA explica o gabarito do arquivo e pode errar o motivo. Confira no material.') : null,
      h('div', { class: 'fila' },
        iaDisponivel !== false && (!q.explicacao || q.explicacaoPorIA) ? h('button', { class: 'botao pequeno', type: 'button', disabled: ui.explicando, onclick: () => pedirExplicacao(app, q) }, q.explicacao ? 'Pedir outra explicação à IA' : 'Pedir explicação à IA') : null,
        h('button', { class: 'botao pequeno', type: 'button', onclick: () => escreverExplicacao(app, q) }, q.explicacao && !q.explicacaoPorIA ? 'Editar explicação' : 'Escrever a minha'))));
  if (!r.acertou && !r.branco) {
    corpo.push(h('div', { class: 'pilha-curta' },
      h('span', { class: 'rotulo' }, 'Por que você errou?'),
      h('div', { class: 'fila' }, MOTIVOS.map((m) => h('button', { class: ['botao', r.motivo === m ? 'primario' : ''], type: 'button', 'aria-pressed': String(r.motivo === m), onclick: () => escolherMotivo(app, m) }, ROTULO_MOTIVO[m])))));
  }
  if (r.motivo === 'confundi' && (q.temas || []).length) {
    corpo.push(h('div', { class: 'fila' },
      h('span', { class: 'suave pequeno' }, 'Confundiu com outro tema? Marcar o par faz os dois serem intercalados nas revisões.'),
      h('button', { class: 'botao pequeno', type: 'button', onclick: async () => {
        const escolhidos = await escolherTemas(app, [], { titulo: 'Com qual tema você confundiu?' });
        if (!escolhidos) return;
        let pares = app.store.confusoes();
        for (const id of escolhidos) pares = adicionarPar(pares, q.temas[0], id, app.agora());
        if (pares !== app.store.confusoes()) tentar(() => app.store.salvarConfusoes(pares), 'Par marcado como "confundo".');
      } }, 'Marcar o par')));
  }
  if (t.volta) corpo.push(h('p', { class: 'suave pequeno' }, 'Esta questão volta daqui a pouco, nesta mesma sessão, até você acertar.'));
  corpo.push(h('div', { class: 'fila entre' },
    h('div', { class: 'fila' },
      h('button', { class: 'botao pequeno', type: 'button', 'aria-pressed': String(Boolean(q.marcada)), onclick: () => tentar(() => app.store.salvarQuestao(marcarQuestao(q, !q.marcada, app.agora(), d.cfg)), q.marcada ? 'Marca removida.' : 'Marcada para revisar.') }, q.marcada ? '★ Marcada' : '☆ Marcar para revisar'),
      h('button', { class: 'botao pequeno', type: 'button', onclick: async () => {
        if (await confirmar('Marcar como suspeita?', 'A questão sai dos treinos até você revisar o enunciado ou o gabarito no Banco.', { rotulo: 'Marcar como suspeita' })) tentar(() => app.store.salvarQuestao({ ...q, situacao: 'suspeita' }), 'Questão marcada como suspeita.');
      } }, 'Questão com problema'),
      q.origem === 'ia' && (q.trechosFonte || []).length && iaDisponivel !== false ? h('button', { class: 'botao pequeno', type: 'button', onclick: () => app.contestar(q) }, 'Contestar') : null),
    h('button', { class: 'botao grande primario', type: 'button', disabled: precisaMotivo, title: precisaMotivo ? 'Escolha o motivo do erro' : null, onclick: () => avancar(app) }, fim ? 'Ver resultado' : 'Próxima')));
  return h('section', { class: 'cartao pilha' }, corpo);
}

function cartaoResumo(app, d) {
  const { resumo: r, temas, comCronometro } = ui.ultimoResumo;
  const pct = (x) => (x.acertos + x.erros ? `${Math.round((x.acertos / (x.acertos + x.erros)) * 100)}%` : 'sem respostas');
  return h('section', { class: 'cartao pilha' },
    h('div', { class: 'fila entre' }, h('h2', null, 'Resultado do treino'),
      h('button', { class: 'botao fantasma pequeno', type: 'button', onclick: () => { ui.ultimoResumo = null; app.redesenhar(); } }, 'Fechar')),
    h('div', { class: 'resumo-dia' },
      h('div', { class: 'medida' }, h('span', { class: 'rot' }, 'Acertos'), h('span', { class: 'valor' }, `${r.acertos} de ${r.total}`), h('span', { class: 'nota' }, 'na primeira tentativa')),
      h('div', { class: 'medida' }, h('span', { class: 'rot' }, 'Erros e brancos'), h('span', { class: 'valor' }, `${r.erros} e ${r.brancos}`), h('span', { class: 'nota' }, r.erradas ? `${r.recuperadas} de ${r.erradas} recuperadas na sessão` : null)),
      h('div', { class: 'medida' }, h('span', { class: 'rot' }, 'Saldo líquido'), h('span', { class: 'valor' }, `${r.liquido} de ${r.total}`), h('span', { class: 'nota' }, 'acertos menos erros, com o desconto da prova'))),
    h('div', { class: 'rolagem' }, h('table', null,
      h('thead', null, h('tr', null, h('th', null, 'Confiança'), h('th', { class: 'n' }, 'Respondidas'), h('th', { class: 'n' }, 'Acerto'))),
      h('tbody', null, CONFIANCAS.map((c) => h('tr', null, h('td', null, ROTULO_CONFIANCA[c]), h('td', { class: 'n' }, String(r.porConfianca[c].total)), h('td', { class: 'n' }, pct(r.porConfianca[c]))))))),
    h('p', { class: 'suave pequeno' }, `Com o desconto configurado, responder só compensa com chance de acerto acima de ${Math.round(r.chanceMinima * 100)}%. Um treino é pouco para concluir; veja o acumulado em Estatísticas.`),
    temas.length ? h('div', { class: 'pilha-curta' }, h('h3', null, 'Temas atualizados'),
      h('ul', { class: 'pequeno', style: { margin: 0, 'padding-left': '18px' } }, temas.map((t) => h('li', null,
        `${t.titulo}: ${t.antes !== t.estado ? `${ROTULO_ESTADO[t.antes]} → ` : ''}${ROTULO_ESTADO[t.estado]}${t.venceEm ? `, revisar em ${dataBR(t.venceEm)}` : ''}`)))) : null,
    comCronometro ? h('p', { class: 'suave pequeno' }, 'O cronômetro estava ligado: o tempo deste treino fica na sessão do cronômetro. Ao concluir essa sessão, não registre de novo o resultado destes temas.') : null);
}

function cartaoInicio(app, d) {
  const disponiveis = d.questoes.filter(treinavel);
  const vencidas = questoesParaRefazer(d.questoes, d.hoje).length;
  if (!app.store.estado.questoesCarregadas && !d.questoes.length) return h('p', { class: 'carregando' }, 'Carregando questões…');
  if (!disponiveis.length) {
    return vazio('Nenhuma questão pronta para treino', 'Entram no treino as questões aprovadas e com gabarito. Importe uma prova ou cadastre questões no Banco.');
  }
  const selecionadas = filtrar(d);
  const porOrigem = ORIGENS.map((o) => `${disponiveis.filter((q) => q.origem === o).length} ${ROTULO_ORIGEM[o].toLowerCase()}`).join(', ');
  return h('section', { class: 'cartao pilha' },
    h('div', null, h('h2', null, 'Novo treino'),
      h('p', { class: 'suave pequeno' }, `${disponiveis.length} questões prontas (${porOrigem}). ${vencidas} para refazer hoje.`)),
    h('div', { class: 'campos' },
      campo('Origem', seletor('tr-origem', [{ valor: '', rotulo: 'Todas' }, ...ORIGENS.map((o) => ({ valor: o, rotulo: ROTULO_ORIGEM[o] }))], filtro.origem, (v) => { filtro.origem = v; app.redesenhar(); })),
      campo('Disciplina', seletor('tr-disc', [{ valor: '', rotulo: 'Todas' }, ...d.disciplinas.filter((x) => !x.arquivado).sort((a, b) => a.ordem - b.ordem).map((x) => ({ valor: x.id, rotulo: x.nome }))], filtro.disciplinaId, (v) => { filtro.disciplinaId = v; app.redesenhar(); })),
      campo('Caderno', seletor('tr-caderno', [{ valor: '', rotulo: 'Todos' }, ...d.cadernos.map((c) => ({ valor: c.id, rotulo: c.nome }))], filtro.cadernoId, (v) => { filtro.cadernoId = v; app.redesenhar(); })),
      campo('Quantidade', seletor('tr-qtd', [5, 10, 20, 40].map((n) => ({ valor: n, rotulo: `${n} questões` })), filtro.quantidade, (v) => { filtro.quantidade = Number(v); }))),
    h('div', { class: 'pilha-curta' },
      h('span', { class: 'rotulo' }, 'Temas'),
      h('div', { class: 'fila' },
        h('span', { class: filtro.temaIds.length ? null : 'suave pequeno' }, filtro.temaIds.length ? tituloDosTemas(filtro.temaIds, d, { max: 4 }) : 'Todos os temas'),
        h('button', { class: 'botao pequeno', type: 'button', onclick: async () => { const r = await escolherTemas(app, filtro.temaIds); if (r) { filtro.temaIds = r; app.redesenhar(); } } }, 'Escolher temas'),
        filtro.temaIds.length ? h('button', { class: 'botao pequeno fantasma', type: 'button', onclick: () => { filtro.temaIds = []; app.redesenhar(); } }, 'Limpar') : null)),
    h('label', { class: 'marcar' }, h('input', { type: 'checkbox', id: 'tr-vencidas', checked: filtro.soVencidas, onchange: (e) => { filtro.soVencidas = e.target.checked; app.redesenhar(); } }),
      h('span', null, 'Só questões para refazer (erradas ou marcadas, com revisão vencida)')),
    h('div', { class: 'fila' },
      h('button', { class: 'botao grande primario', type: 'button', onclick: () => comecar(app) }, 'Começar treino'),
      h('span', { class: 'suave pequeno' }, `${selecionadas.length} questões combinam com os filtros. Vencidas entram primeiro; depois, as nunca respondidas.`)));
}

export function render(app) {
  const d = dados(app);
  const partes = [];
  if (d.treino) {
    const q = d.questaoPorId.get(d.treino.atual);
    if (q) partes.push(cartaoPergunta(app, d, d.treino, q));
    else if (!app.store.estado.questoesCarregadas) partes.push(h('p', { class: 'carregando' }, 'Carregando o treino em andamento…'));
    else {
      partes.push(h('div', { class: 'aviso' }, h('span', { class: 'cresce' }, d.treino.atual ? 'A questão atual do treino não existe mais.' : 'O treino chegou ao fim.'),
        h('button', { class: 'botao pequeno', type: 'button', onclick: () => tentar(() => (d.treino.fila.length ? app.store.salvarTreino(proxima({ ...d.treino, respondida: false })) : encerrar(app))) }, d.treino.fila.length ? 'Pular para a próxima' : 'Ver resultado')));
    }
    return h('div', { class: 'pilha' }, partes);
  }
  if (ui.ultimoResumo) partes.push(cartaoResumo(app, d));
  partes.push(cartaoInicio(app, d));
  return h('div', { class: 'pilha' }, partes);
}

export { pilulaEstado };
