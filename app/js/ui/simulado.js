// Simulado: folha de respostas com tempo, sem feedback durante a prova; correção e nota líquida ao final.
import { h, vazio, campo, seletor, torrada, confirmar } from './dom.js';
import { dados, tituloDosTemas } from './comum.js';
import { tentar } from './acoes.js';
import { simuladoDeCaderno, montarSimulado, novoSimulado, tempoRestanteMin, responderSimulado, corrigirSimulado, tentativasDoSimulado, registroDoSimulado } from '../core/simulado.js';
import { treinavel, registrarTentativaNaQuestao, ROTULO_ORIGEM, ORIGENS, alertaLegislacao } from '../core/questoes.js';
import { aplicarTreinoAosTemas } from '../core/treino.js';
import { fecharSessao, novoId } from '../core/sessao.js';
import { dataBR, duracaoBR, horaSP, diaSP } from '../core/tempo.js';
import { numeroBR } from './dom.js';

const ui = { fonte: 'montado', cadernoId: '', origem: 'prova_real', tamanho: 30, vendo: null, ocupado: false, relogio: null };

function relogioTexto(minutos) {
  const seg = Math.max(0, Math.round(minutos * 60));
  const hh = Math.floor(seg / 3600), mm = Math.floor((seg % 3600) / 60), ss = seg % 60;
  return `${hh}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function ligarRelogio(app) {
  if (ui.relogio) return;
  ui.relogio = setInterval(() => {
    const sim = app.store.simulado();
    const el = document.getElementById('sim-tempo');
    if (!sim || !el) { if (!sim) { clearInterval(ui.relogio); ui.relogio = null; } return; }
    const resta = tempoRestanteMin(sim, app.agora());
    el.textContent = resta > 0 ? relogioTexto(resta) : 'Tempo esgotado';
    if (resta <= 0 && !el.dataset.fim) { el.dataset.fim = '1'; app.redesenhar(); }
  }, 1000);
}

async function comecar(app) {
  const d = dados(app);
  if (d.simulado) return null;
  if (d.treino) return torrada('Há um treino em andamento. Encerre o treino antes de começar um simulado.', 'erro');
  let montado, descricao;
  if (ui.fonte === 'caderno') {
    const c = d.cadernos.find((x) => x.id === ui.cadernoId);
    if (!c) return torrada('Escolha a prova.', 'erro');
    montado = simuladoDeCaderno(d.questoes, c.id);
    descricao = c.nome;
  } else {
    montado = montarSimulado({ questoes: d.questoes, disciplinas: d.disciplinas, temaPorId: d.temaPorId, cfg: d.cfg, tamanho: ui.tamanho, origem: ui.origem, semente: Date.now() % 100000 });
    descricao = `Montado pelos pesos, ${ui.origem ? ROTULO_ORIGEM[ui.origem].toLowerCase() : 'todas as origens'}`;
  }
  if (!montado.ids.length) return torrada('Não há questões prontas para este simulado.', 'erro');
  if (montado.faltas.length) {
    const nomes = montado.faltas.map((f) => `${d.discPorId.get(f.disciplinaId)?.nome}: faltam ${f.faltam}`).join('; ');
    if (!(await confirmar('O banco não cobre todas as disciplinas', `O simulado sai com ${montado.ids.length} questões em vez de ${ui.tamanho}, e a proporção entre disciplinas fica diferente da prova. ${nomes}.`, { rotulo: 'Começar assim mesmo' }))) return null;
  }
  const duracaoMin = Math.max(5, Math.round((d.cfg.prova.duracaoMin * montado.ids.length) / d.cfg.prova.itens));
  ui.vendo = null;
  return tentar(() => app.store.salvarSimulado(novoSimulado({ id: novoId('sim'), ids: montado.ids, anuladas: montado.anuladas, duracaoMin, descricao, cadernoId: ui.fonte === 'caderno' ? ui.cadernoId : null }, app.agora())));
}

async function marcarResposta(app, qid, resposta) {
  const sim = app.store.simulado();
  const novo = responderSimulado(sim, qid, resposta, app.agora());
  if (novo === sim) return torrada('O tempo acabou: a folha de respostas está fechada. Entregue a prova.', 'erro');
  return tentar(() => app.store.salvarSimulado(novo));
}

/** Entrega: corrige, grava o resultado, as tentativas, os temas e a sessão. */
async function entregar(app) {
  if (ui.ocupado) return;
  const d = dados(app);
  const sim = d.simulado;
  const respondidas = Object.keys(sim.respostas).length;
  const acabou = tempoRestanteMin(sim, app.agora()) <= 0;
  if (!acabou && !(await confirmar('Entregar a prova?', `${respondidas} de ${sim.fila.length} respondidas; ${sim.fila.length - respondidas} ficam em branco. Depois de entregar, a correção aparece e não dá para voltar.`, { rotulo: 'Entregar' }))) return;
  ui.ocupado = true;
  await tentar(async () => {
    const agora = app.agora();
    const resultado = corrigirSimulado(sim, d.questaoPorId, d.cfg, { temaPorId: d.temaPorId, discPorId: d.discPorId });
    const registro = registroDoSimulado(sim, resultado, agora);
    await app.store.salvarRegistroDeSimulado(registro);
    await app.store.registrarTentativas(tentativasDoSimulado(sim, resultado, d.questaoPorId, agora));
    for (const r of resultado.itens) {
      const q = d.questaoPorId.get(r.qid);
      if (q) await app.store.salvarQuestao(registrarTentativaNaQuestao(q, { acertou: r.acertou, branco: r.branco, confianca: null }, agora, d.cfg).questao);
    }
    for (const tema of aplicarTreinoAosTemas({ porTema: resultado.porTema }, d.temas, agora, d.cfg)) await app.store.salvarTema(tema);
    if (registro.minutos >= 0.5 && !d.cronometro) {
      const fim = new Date(new Date(sim.inicio).getTime() + registro.minutos * 60000).toISOString();
      await app.store.salvarSessao(fecharSessao({
        id: novoId('s'), tipo: 'simulado', temaIds: [...resultado.porTema.keys()].slice(0, 60), material: '', notas: `Simulado: ${numeroBR(registro.nota, 1)} pontos líquidos (${sim.descricao})`,
        segmentos: [{ inicio: sim.inicio, fim }], minutosRecuperacao: 0, origem: 'simulado', simuladoId: sim.id,
      }, agora));
    }
    ui.vendo = registro.id;
    await app.store.apagarSimulado();
  });
  ui.ocupado = false;
  app.redesenhar();
}

function vistaProva(app, d, sim) {
  ligarRelogio(app);
  const resta = tempoRestanteMin(sim, app.agora());
  const fechado = resta <= 0;
  const pos = Math.min(Math.max(0, sim.posicao || 0), sim.fila.length - 1);
  const qid = sim.fila[pos];
  const q = d.questaoPorId.get(qid);
  const irPara = (n) => tentar(() => app.store.salvarSimulado({ ...app.store.simulado(), posicao: n }));
  const respondidas = Object.keys(sim.respostas).length;
  const grade = h('div', { class: 'grade-simulado', role: 'navigation', 'aria-label': 'Questões' }, sim.fila.map((id, n) => h('button', {
    type: 'button', class: [n === pos ? 'atual' : '', sim.respostas[id] ? 'feita' : '', sim.marcadas?.[id] ? 'marcada' : ''],
    'aria-label': `Questão ${n + 1}${sim.respostas[id] ? ', respondida' : ', em branco'}${sim.marcadas?.[id] ? ', marcada para rever' : ''}`, onclick: () => irPara(n),
  }, String(n + 1))));
  const topo = h('section', { class: 'cartao fila entre' },
    h('div', null, h('strong', { class: 'relogio-simulado mono', id: 'sim-tempo', role: 'timer' }, fechado ? 'Tempo esgotado' : relogioTexto(resta)),
      h('div', { class: 'suave pequeno' }, `${sim.descricao} · ${respondidas} de ${sim.fila.length} respondidas · começou às ${horaSP(sim.inicio)}`)),
    h('button', { class: 'botao grande primario', type: 'button', disabled: ui.ocupado, onclick: () => entregar(app) }, 'Entregar prova'));
  if (!q) {
    return h('div', { class: 'pilha' }, topo, app.store.estado.questoesCarregadas ? h('div', { class: 'aviso' }, 'Esta questão não existe mais no banco.') : h('p', { class: 'carregando' }, 'Carregando as questões…'), grade);
  }
  const atual = sim.respostas[qid] || null;
  const lista = q.formato === 'certo_errado' ? [{ v: 'C', rotulo: 'Certo', texto: '' }, { v: 'E', rotulo: 'Errado', texto: '' }] : (q.alternativas || []).map((a) => ({ v: a.letra, rotulo: a.letra, texto: a.texto }));
  const opcoes = h('div', { class: ['opcoes-resposta', q.formato === 'certo_errado' ? 'duas' : ''], role: 'radiogroup', 'aria-label': 'Sua resposta' },
    lista.map((o) => h('button', { class: 'opcao-resposta', type: 'button', role: 'radio', 'aria-checked': String(atual === o.v), disabled: fechado, onclick: () => marcarResposta(app, qid, atual === o.v ? null : o.v) },
      h('strong', null, o.rotulo), o.texto ? h('span', null, o.texto) : null)));
  return h('div', { class: 'pilha' },
    topo,
    fechado ? h('div', { class: 'aviso critico' }, 'O tempo acabou. A folha de respostas está fechada: entregue a prova para ver a correção.') : null,
    h('section', { class: 'cartao pilha' },
      h('div', { class: 'fila entre' }, h('strong', { class: 'num' }, `Questão ${pos + 1} de ${sim.fila.length}`),
        h('span', { class: 'suave pequeno' }, atual ? 'Toque de novo na resposta para deixar em branco.' : 'Em branco vale zero; erro desconta.')),
      q.textoBase ? h('details', { class: 'texto-base', open: q.textoBase.length < 900 }, h('summary', null, 'Texto-base'), h('p', { class: 'texto-questao' }, q.textoBase)) : null,
      h('p', { class: 'texto-questao enunciado' }, q.enunciado),
      opcoes,
      h('div', { class: 'fila entre' },
        h('label', { class: 'marcar' }, h('input', { type: 'checkbox', id: 'sim-marcar', checked: Boolean(sim.marcadas?.[qid]), onchange: (e) => { const marcadas = { ...(sim.marcadas || {}) }; if (e.target.checked) marcadas[qid] = true; else delete marcadas[qid]; tentar(() => app.store.salvarSimulado({ ...app.store.simulado(), marcadas })); } }), h('span', null, 'Marcar para rever')),
        h('div', { class: 'fila' },
          h('button', { class: 'botao', type: 'button', disabled: pos === 0, onclick: () => irPara(pos - 1) }, '‹ Anterior'),
          h('button', { class: 'botao', type: 'button', disabled: pos >= sim.fila.length - 1, onclick: () => irPara(pos + 1) }, 'Próxima ›')))),
    h('section', { class: 'cartao pilha-curta' }, h('span', { class: 'rotulo' }, 'Folha de respostas'), grade,
      h('div', { class: 'legenda' }, h('span', null, h('i', { style: { background: 'var(--acento)' } }), 'respondida'), h('span', null, h('i', { style: { background: 'var(--superficie-2)', border: '1px solid var(--borda)' } }), 'em branco'), h('span', null, h('i', { style: { background: 'var(--alerta)' } }), 'marcada para rever'))));
}

function vistaResultado(app, d, reg) {
  const ctx = { temaPorId: d.temaPorId, discPorId: d.discPorId, anoAtual: Number(d.hoje.slice(0, 4)) };
  const linhaConta = (a) => [String(a.acertos), String(a.erros), String(a.brancos), numeroBR(a.pontos, 1)];
  const disc = Object.entries(reg.porDisciplina || {}).map(([id, a]) => ({ nome: d.discPorId.get(id)?.nome || 'Disciplina removida', ordem: d.discPorId.get(id)?.ordem ?? 99, ...a })).sort((a, b) => a.ordem - b.ordem);
  const tabela = (cab, linhas) => h('div', { class: 'rolagem' }, h('table', null, h('thead', null, h('tr', null, cab.map((c, i) => h('th', { class: i ? 'n' : null }, c)))),
    h('tbody', null, linhas.map((l) => h('tr', null, l.map((v, i) => h('td', { class: i ? 'n' : null }, v)))))));
  return h('div', { class: 'pilha' },
    h('div', { class: 'fila entre' }, h('h2', null, `Resultado: ${reg.descricao}`),
      h('button', { class: 'botao', type: 'button', onclick: () => { ui.vendo = null; app.redesenhar(); } }, 'Fechar')),
    h('section', { class: 'cartao pilha' },
      h('div', { class: ['resultado', reg.eliminado ? 'critico' : 'ok'] }, h('strong', null, `${numeroBR(reg.nota, 2)} pontos líquidos`),
        h('span', null, reg.eliminado ? `abaixo do mínimo de ${reg.minimo}: eliminaria` : `acima do mínimo de ${reg.minimo}`),
        h('span', { class: 'suave' }, `escala de ${reg.pontosTotal} pontos`)),
      h('div', { class: 'resumo-dia' },
        h('div', { class: 'medida' }, h('span', { class: 'rot' }, 'Acertos'), h('span', { class: 'valor' }, String(reg.acertos)), h('span', { class: 'nota' }, `de ${reg.total} itens`)),
        h('div', { class: 'medida' }, h('span', { class: 'rot' }, 'Erros'), h('span', { class: 'valor' }, String(reg.erros)), h('span', { class: 'nota' }, 'cada um desconta um item')),
        h('div', { class: 'medida' }, h('span', { class: 'rot' }, 'Em branco'), h('span', { class: 'valor' }, String(reg.brancos)), h('span', { class: 'nota' }, reg.anuladas ? `${reg.anuladas} anuladas na prova original` : 'valem zero')),
        h('div', { class: 'medida' }, h('span', { class: 'rot' }, 'Tempo'), h('span', { class: 'valor' }, duracaoBR(reg.minutos)), h('span', { class: 'nota' }, `de ${duracaoBR(reg.duracaoMin)} · ${dataBR(reg.dia, true)}`))),
      h('p', { class: 'suave pequeno' }, `Cada item valeu ${numeroBR(reg.valorItem, 3)} ponto: ${reg.pontosTotal} ÷ (${reg.total + reg.anuladas} itens − ${reg.anuladas} anulados). Nota = (acertos − erros × ${d.cfg.prova.descontoErro}) × valor do item.${reg.total + reg.anuladas !== d.cfg.prova.itens ? ` Simulado menor que a prova (${d.cfg.prova.itens} itens): a nota está na mesma escala, mas oscila mais.` : ''}`)),
    h('div', { class: 'grade-larga' },
      h('section', { class: 'cartao' }, h('h2', null, 'Por grupo'), tabela(['Grupo', 'Acertos', 'Erros', 'Brancos', 'Pontos'], [['Conhecimentos gerais', ...linhaConta(reg.porGrupo.gerais)], ['Conhecimentos específicos', ...linhaConta(reg.porGrupo.especificos)]])),
      h('section', { class: 'cartao' }, h('h2', null, 'Por disciplina'), disc.length ? tabela(['Disciplina', 'Acertos', 'Erros', 'Brancos', 'Pontos'], disc.map((a) => [a.nome, ...linhaConta(a)])) : h('p', { class: 'suave' }, 'As questões deste simulado não têm tema.'))),
    h('section', { class: 'cartao justo' }, h('ul', { class: 'lista' }, reg.itens.map((r, n) => {
      const q = d.questaoPorId.get(r.qid);
      const estado = r.branco ? ['em branco', 'alerta'] : (r.acertou ? ['acertou', 'ok'] : ['errou', 'critico']);
      if (!q) return h('li', null, h('span', { class: 'pilula' }, String(n + 1)), h('span', { class: 'suave' }, 'Questão removida do banco.'));
      const texto = (v) => (q.formato === 'certo_errado' ? (v === 'C' ? 'Certo' : 'Errado') : v);
      return h('li', { class: 'item-questao' }, h('details', { class: 'cresce' },
        h('summary', { class: 'fila' }, h('strong', { class: 'num' }, `${n + 1}.`), h('span', { class: ['pilula', estado[1]] }, estado[0]),
          h('span', { class: 'previa cresce' }, q.enunciado)),
        h('div', { class: 'pilha-curta', style: { 'padding-top': '10px' } },
          q.textoBase ? h('p', { class: 'texto-questao suave' }, q.textoBase) : null,
          h('p', { class: 'texto-questao' }, q.enunciado),
          q.alternativas.length ? h('ul', { class: 'lista-simples' }, q.alternativas.map((a) => h('li', { class: a.letra === q.gabarito ? 'correta' : null }, `${a.letra}) ${a.texto}`))) : null,
          h('p', null, h('strong', null, `Gabarito: ${texto(q.gabarito)}. `), r.branco ? 'Você deixou em branco.' : `Você respondeu ${texto(r.resposta)}.`),
          alertaLegislacao(q, ctx) ? h('p', { class: 'aviso' }, 'Prova antiga de direito: conferir a legislação atual.') : null,
          q.explicacao ? h('p', { class: 'texto-questao' }, q.explicacaoPorIA ? h('span', { class: 'pilula alerta' }, 'explicação por IA') : null, ' ', q.explicacao) : h('p', { class: 'suave pequeno' }, 'Sem explicação cadastrada. No treino dá para pedir à IA ou escrever a sua.'),
          h('div', { class: 'suave pequeno' }, tituloDosTemas(q.temas, d)))));
    }))));
}

function vistaInicio(app, d) {
  const prontas = d.questoes.filter(treinavel);
  const provas = d.cadernos.filter((c) => c.tipo === 'prova' && prontas.some((q) => q.cadernoId === c.id));
  if (!ui.cadernoId && provas.length) ui.cadernoId = provas[0].id;
  const historico = app.store.simulados().sort((a, b) => (a.inicio < b.inicio ? 1 : -1));
  const nProva = d.cfg.prova.itens;
  const previa = ui.fonte === 'caderno'
    ? (() => { const m = ui.cadernoId ? simuladoDeCaderno(d.questoes, ui.cadernoId) : { ids: [], anuladas: 0 }; return `${m.ids.length} questões${m.anuladas ? ` e ${m.anuladas} anuladas` : ''}; tempo de ${duracaoBR(Math.max(5, Math.round((d.cfg.prova.duracaoMin * m.ids.length) / nProva)))}.`; })()
    : `${ui.tamanho} questões, divididas pelos pesos das disciplinas; tempo de ${duracaoBR(Math.max(5, Math.round((d.cfg.prova.duracaoMin * ui.tamanho) / nProva)))}.`;
  const partes = [];
  if (!prontas.length) partes.push(vazio('Nenhuma questão pronta para simulado', 'O simulado usa as questões aprovadas do banco. Importe uma prova ou aprove questões primeiro.'));
  else {
    partes.push(h('section', { class: 'cartao pilha' },
      h('div', null, h('h2', null, 'Novo simulado'), h('p', { class: 'suave pequeno' }, `Sem feedback durante a prova. Ao entregar, a nota sai pela regra do edital: acerto soma, erro desconta, branco vale zero, mínimo de ${d.cfg.prova.minimoObjetiva} pontos.`)),
      h('div', { class: 'campos' },
        campo('De onde vêm as questões', seletor('sim-fonte', [{ valor: 'montado', rotulo: 'Montar pelos pesos das disciplinas' }, ...(provas.length ? [{ valor: 'caderno', rotulo: 'Uma prova importada, inteira' }] : [])], ui.fonte, (v) => { ui.fonte = v; app.redesenhar(); })),
        ui.fonte === 'caderno'
          ? campo('Prova', seletor('sim-caderno', provas.map((c) => ({ valor: c.id, rotulo: c.nome })), ui.cadernoId, (v) => { ui.cadernoId = v; app.redesenhar(); }))
          : campo('Origem', seletor('sim-origem', [...ORIGENS.map((o) => ({ valor: o, rotulo: ROTULO_ORIGEM[o] })), { valor: '', rotulo: 'Todas (não recomendado)' }], ui.origem, (v) => { ui.origem = v; app.redesenhar(); }), 'O indicador de preparo só usa provas reais.'),
        ui.fonte === 'caderno' ? null : campo('Tamanho', seletor('sim-tamanho', [...new Set([10, 30, 60, nProva])].sort((a, b) => a - b).map((n) => ({ valor: n, rotulo: n === nProva ? `${n} itens (prova inteira)` : `${n} itens` })), ui.tamanho, (v) => { ui.tamanho = Number(v); app.redesenhar(); }))),
      h('p', { class: 'pequeno' }, previa),
      h('div', null, h('button', { class: 'botao grande primario', type: 'button', disabled: !app.store.podeGravar(), onclick: () => comecar(app) }, 'Começar simulado'))));
  }
  if (historico.length) {
    partes.push(h('section', { class: 'cartao pilha-curta' }, h('h2', null, 'Simulados feitos'),
      h('div', { class: 'rolagem' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Dia'), h('th', null, 'Simulado'), h('th', { class: 'n' }, 'Itens'), h('th', { class: 'n' }, 'Nota líquida'), h('th', null, ''))),
        h('tbody', null, historico.map((s) => h('tr', null, h('td', null, dataBR(s.dia, true)), h('td', null, s.descricao), h('td', { class: 'n' }, String(s.total)),
          h('td', { class: 'n' }, `${numeroBR(s.nota, 1)}${s.eliminado ? ' (abaixo do mínimo)' : ''}`),
          h('td', null, h('div', { class: 'fila' }, h('button', { class: 'botao pequeno', type: 'button', onclick: () => { ui.vendo = s.id; app.ir('questoes'); } }, 'Ver'),
            h('button', { class: 'botao pequeno perigo', type: 'button', onclick: async () => { if (await confirmar('Apagar este simulado do histórico?', 'Sai da lista de simulados. As tentativas já registradas continuam nas estatísticas de acerto.', { rotulo: 'Apagar', perigo: true })) tentar(() => app.store.apagarRegistroDeSimulado(s.id)); } }, 'Apagar'))))))))));
  }
  return h('div', { class: 'pilha' }, partes);
}

export function render(app) {
  const d = dados(app);
  if (d.simulado) return vistaProva(app, d, d.simulado);
  const reg = ui.vendo ? app.store.simulados().find((s) => s.id === ui.vendo) : null;
  if (reg) return vistaResultado(app, d, reg);
  return vistaInicio(app, d);
}

export { diaSP };
