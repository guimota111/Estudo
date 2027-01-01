// Tela Cronograma: semana e mês. O passado mostra o que foi feito; de hoje em diante, o plano simulado.
// Arrastar (ou "mover") um item fixa o item em outro dia.
import { h, abrirDialogo, torrada, segmentado } from './dom.js';
import { dados, tituloDosTemas } from './comum.js';
import { tentar } from './acoes.js';
import { planejarPeriodo, redistribuirFixados, minutosDisponiveis, cargaDeRevisoes } from '../core/plano.js';
import { tempoPorDia, ROTULO_TIPO, minutosDaSessaoPorDia } from '../core/stats.js';
import { somarDias, inicioDaSemana, nomeDia, dataBR, duracaoBR, diffDias, mesDe, somarMeses, diasDoMes, nomeMes, diaDaSemana, maiuscula } from '../core/tempo.js';
import { novoId } from '../core/sessao.js';
import { questoesParaRefazer } from '../core/questoes.js';

const ui = { modo: 'semana', inicio: null, mes: null };
const HORIZONTE_SIMULADO = 42;

async function fixar(app, item, dia) {
  const base = { tipo: item.tipo === 'erros' ? 'questoes' : item.tipo, temaIds: item.temaIds, minutos: item.minutos, data: dia };
  await tentar(() => app.store.salvarAgenda(item.agendaId ? { id: item.agendaId, ...base } : { id: novoId('a'), ...base }),
    `Item fixado em ${nomeDia(dia)}, ${dataBR(dia)}.`);
}

async function menuMover(app, d, item, diaAtual) {
  const dias = Array.from({ length: 14 }, (_, i) => somarDias(d.hoje, i)).filter((x) => x !== diaAtual);
  const r = await abrirDialogo({
    titulo: 'Mover para outro dia',
    corpo: [
      h('p', null, h('strong', null, ROTULO_TIPO[item.tipo] || item.tipo), ` · ${tituloDosTemas(item.temaIds, d)}`),
      h('div', { class: 'grade' }, dias.map((dia) => h('button', { class: 'botao', type: 'button', onclick: (e) => { e.currentTarget.closest('dialog').close(); fixar(app, item, dia); } },
        `${nomeDia(dia)}, ${dataBR(dia)}`))),
    ],
    acoes: [
      item.agendaId ? { rotulo: 'Remover fixação', valor: 'soltar' } : null,
      { rotulo: 'Cancelar', valor: null },
    ].filter(Boolean),
  });
  if (r === 'soltar') await tentar(() => app.store.apagarAgenda(item.agendaId), 'Fixação removida: o item volta ao plano automático.');
}

function blocoPlanejado(app, d, item, dia) {
  if (item.tipo === 'erros') {
    return h('div', { class: 'bloco tipo-erros', title: item.motivo },
      h('div', { class: 't' }, 'Questões para refazer'),
      h('div', { class: 'm' }, h('span', { class: 'num' }, `${item.minutos} min · ${item.motivo}`)));
  }
  return h('div', {
    class: ['bloco', `tipo-${item.tipo}`], draggable: 'true',
    ondragstart: (e) => { e.dataTransfer.setData('text/plain', JSON.stringify({ item, dia })); e.dataTransfer.effectAllowed = 'move'; },
    title: item.motivo,
  },
  h('div', { class: 't' }, item.tipo === 'erros' ? 'Questões para refazer' : tituloDosTemas(item.temaIds, d, { max: 2 })),
  h('div', { class: 'm' }, h('span', { class: 'num' }, `${ROTULO_TIPO[item.tipo] || item.tipo} · ${item.minutos} min${item.fixado ? ' · fixado' : ''}`),
    h('button', { type: 'button', onclick: () => menuMover(app, d, item, dia) }, 'mover')));
}

function colunaDia(app, d, dia, plano, feitoPorDia, sessoesDoDia, perdidos) {
  const passado = dia < d.hoje;
  const ehHoje = dia === d.hoje;
  const disponivel = minutosDisponiveis(dia, d.cfg);
  const feito = feitoPorDia.get(dia) || 0;
  const corpo = h('div', { class: 'corpo' });
  for (const s of sessoesDoDia) {
    corpo.append(h('div', { class: 'bloco feito' },
      h('div', { class: 't' }, tituloDosTemas(s.sessao.temaIds, d, { max: 2 })),
      h('div', { class: 'm' }, h('span', { class: 'num' }, `${ROTULO_TIPO[s.sessao.tipo]} · ${Math.round(s.minutos)} min · feito`))));
  }
  for (const a of perdidos) {
    corpo.append(h('div', { class: 'bloco perdido' },
      h('div', { class: 't' }, tituloDosTemas(a.temaIds, d, { max: 2 })),
      h('div', { class: 'm' }, h('span', null, 'fixado e não feito'))));
  }
  if (plano) for (const item of plano.itens) corpo.append(blocoPlanejado(app, d, item, dia));
  if (!corpo.children.length) corpo.append(h('span', { class: 'suave pequeno' }, passado ? 'Sem registro' : (disponivel ? 'Nada planejado' : 'Dia sem tempo planejado')));
  const col = h('section', { class: ['dia', ehHoje ? 'hoje' : '', passado ? 'passado' : ''], 'aria-label': `${nomeDia(dia, true)}, ${dataBR(dia)}` },
    h('header', null, h('strong', null, `${nomeDia(dia)} ${dataBR(dia)}`),
      h('span', { class: 'num' }, passado || ehHoje ? `${duracaoBR(feito)} de ${duracaoBR(disponivel)}` : `${duracaoBR(plano ? plano.usado : 0)} de ${duracaoBR(disponivel)}`)),
    corpo);
  if (!passado) {
    col.addEventListener('dragover', (e) => { e.preventDefault(); col.classList.add('alvo'); });
    col.addEventListener('dragleave', () => col.classList.remove('alvo'));
    col.addEventListener('drop', (e) => {
      e.preventDefault();
      col.classList.remove('alvo');
      try {
        const { item, dia: origem } = JSON.parse(e.dataTransfer.getData('text/plain'));
        if (origem !== dia) fixar(app, item, dia);
      } catch (erro) { /* arrasto de fora do app */ }
    });
  }
  return col;
}

function vistaSemana(app, d, simulacao) {
  const inicio = ui.inicio;
  const feitoPorDia = tempoPorDia(d.sessoes);
  const dias = Array.from({ length: 7 }, (_, i) => somarDias(inicio, i));
  const porDia = new Map(dias.map((x) => [x, []]));
  for (const s of d.sessoes) for (const [dia, minutos] of minutosDaSessaoPorDia(s)) if (porDia.has(dia)) porDia.get(dia).push({ sessao: s, minutos });
  const planoPorDia = new Map(simulacao.dias.map((p) => [p.dia, p]));
  return h('div', { class: 'semana' }, dias.map((dia) => colunaDia(app, d, dia, planoPorDia.get(dia) || null, feitoPorDia,
    (porDia.get(dia) || []).sort((a, b) => (a.sessao.inicio < b.sessao.inicio ? -1 : 1)),
    d.agenda.filter((a) => a.data === dia && dia < d.hoje))));
}

function vistaMes(app, d, simulacao) {
  const mes = ui.mes;
  const dias = diasDoMes(mes);
  const feitoPorDia = tempoPorDia(d.sessoes);
  const planoPorDia = new Map(simulacao.dias.map((p) => [p.dia, p]));
  const carga = new Map(cargaDeRevisoes({ temas: d.temas, hoje: d.hoje, dias: 62, cfg: d.cfg }).map((c) => [c.dia, c.revisoes]));
  const primeiro = d.cfg.inicioSemana;
  const recuo = (diaDaSemana(dias[0]) - primeiro + 7) % 7;
  const cab = Array.from({ length: 7 }, (_, i) => h('div', { class: 'cab' }, nomeDia(somarDias(inicioDaSemana(dias[0], primeiro), i))));
  const celulas = [];
  for (let i = 0; i < recuo; i++) celulas.push(h('div', { class: 'celula fora', 'aria-hidden': 'true' }));
  for (const dia of dias) {
    const disponivel = minutosDisponiveis(dia, d.cfg);
    const feito = feitoPorDia.get(dia) || 0;
    const plano = planoPorDia.get(dia);
    const passado = dia < d.hoje;
    const valor = passado || dia === d.hoje ? feito : (plano ? plano.usado : 0);
    const revisoes = plano ? plano.itens.filter((i) => i.tipo === 'revisao').length : (dia > d.hoje ? carga.get(dia) || 0 : 0);
    celulas.push(h('button', { class: ['celula', dia === d.hoje ? 'hoje' : ''], type: 'button',
      'aria-label': `${dataBR(dia)}: ${passado || dia === d.hoje ? `${Math.round(feito)} minutos feitos` : `${valor} minutos planejados`} de ${disponivel}`,
      onclick: () => { ui.modo = 'semana'; ui.inicio = inicioDaSemana(dia, primeiro); app.redesenhar(); } },
    h('span', { class: 'n' }, String(Number(dia.slice(8)))),
    h('div', { class: 'medidor' }, h('i', { style: { width: `${disponivel ? Math.min(100, (valor / disponivel) * 100) : 0}%`, background: passado || dia === d.hoje ? 'var(--serie)' : 'var(--serie-suave)' } })),
    h('span', { class: 'r num' }, passado || dia === d.hoje ? (feito ? duracaoBR(feito) : '') : (revisoes ? `${revisoes} rev.` : ''))));
  }
  return h('div', { class: 'pilha-curta' },
    h('div', { class: 'mes' }, cab, celulas),
    h('div', { class: 'legenda' },
      h('span', null, h('i', { style: { background: 'var(--serie)' } }), 'tempo feito, em relação ao planejado'),
      h('span', null, h('i', { style: { background: 'var(--serie-suave)' } }), 'tempo previsto pelo plano'),
      h('span', null, '"rev." = revisões previstas no dia')));
}

async function replanejar(app, d) {
  const mudancas = redistribuirFixados({ agenda: d.agenda, hoje: d.hoje, cfg: d.cfg });
  const atrasadas = d.temas.filter((t) => !t.arquivado && t.venceEm && t.venceEm < d.hoje).length;
  await tentar(async () => {
    for (const m of mudancas) {
      const a = d.agenda.find((x) => x.id === m.id);
      await app.store.salvarAgenda({ ...a, data: m.para });
    }
  });
  const sim = planejarPeriodo({ hoje: d.hoje, dias: 14, temas: d.temas, disciplinas: d.disciplinas, cfg: d.cfg, minutosFeitosHoje: d.feitoHoje, agenda: d.agenda });
  const zera = sim.dias.find((p) => p.adiadas === 0);
  const partes = [];
  if (mudancas.length) partes.push(`${mudancas.length} ${mudancas.length === 1 ? 'item fixado foi movido' : 'itens fixados foram movidos'} para os próximos dias.`);
  if (atrasadas) partes.push(`${atrasadas} ${atrasadas === 1 ? 'revisão atrasada foi distribuída' : 'revisões atrasadas foram distribuídas'} por prioridade${zera ? `; a fila zera em ${dataBR(zera.dia)}` : '; a fila não zera em 14 dias'}.`);
  if (!partes.length) partes.push('Nada atrasado: o plano já está em dia.');
  torrada(partes.join(' '));
}

export function render(app) {
  const d = dados(app);
  const primeiro = d.cfg.inicioSemana;
  if (!ui.inicio) ui.inicio = inicioDaSemana(d.hoje, primeiro);
  if (!ui.mes) ui.mes = mesDe(d.hoje);
  const simulacao = planejarPeriodo({ hoje: d.hoje, dias: HORIZONTE_SIMULADO, temas: d.temas, disciplinas: d.disciplinas, cfg: d.cfg, minutosFeitosHoje: d.feitoHoje, agenda: d.agenda, erros: questoesParaRefazer(d.questoes, d.hoje), confusoes: d.confusoes });
  const semana = ui.modo === 'semana';
  const titulo = semana ? `${dataBR(ui.inicio)} a ${dataBR(somarDias(ui.inicio, 6), true)}` : nomeMes(ui.mes);
  const andar = (n) => { if (semana) ui.inicio = somarDias(ui.inicio, 7 * n); else ui.mes = somarMeses(ui.mes, n); app.redesenhar(); };
  const longe = semana && diffDias(d.hoje, ui.inicio) >= HORIZONTE_SIMULADO;
  const perdidos = d.agenda.filter((a) => a.data < d.hoje).length;
  return h('div', { class: 'pilha' },
    h('div', { class: 'fila entre' },
      h('div', { class: 'fila' },
        segmentado([{ valor: 'semana', rotulo: 'Semana' }, { valor: 'mes', rotulo: 'Mês' }], ui.modo, (v) => { ui.modo = v; app.redesenhar(); }, 'Visão'),
        h('button', { class: 'botao', type: 'button', 'aria-label': 'Anterior', onclick: () => andar(-1) }, '‹'),
        h('button', { class: 'botao', type: 'button', onclick: () => { ui.inicio = inicioDaSemana(d.hoje, primeiro); ui.mes = mesDe(d.hoje); app.redesenhar(); } }, 'Hoje'),
        h('button', { class: 'botao', type: 'button', 'aria-label': 'Próximo', onclick: () => andar(1) }, '›'),
        h('h2', null, maiuscula(titulo))),
      h('button', { class: 'botao', type: 'button', onclick: () => replanejar(app, d) }, 'Replanejar')),
    perdidos ? h('div', { class: 'aviso' }, h('span', { class: 'cresce' }, `${perdidos} ${perdidos === 1 ? 'item fixado ficou' : 'itens fixados ficaram'} em dias que já passaram.`),
      h('button', { class: 'botao pequeno', type: 'button', onclick: () => replanejar(app, d) }, 'Replanejar')) : null,
    longe ? h('div', { class: 'aviso info' }, `O plano é simulado para os próximos ${HORIZONTE_SIMULADO} dias. Mais adiante ele depende do que você fizer até lá.`) : null,
    semana ? vistaSemana(app, d, simulacao) : vistaMes(app, d, simulacao),
    h('p', { class: 'suave pequeno' }, 'De hoje em diante, os itens são uma estimativa: supõem que o plano de cada dia é cumprido. Arraste um item para outro dia, ou use "mover", para fixá-lo.'));
}
