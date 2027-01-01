// Tela Hoje: lista ordenada, com tempo estimado e o motivo de cada item.
import { h, vazio } from './dom.js';
import { dados, tituloDosTemas, contextoDoTema, pilulaTipo, textoDaProva } from './comum.js';
import { iniciarCronometro, dialogoSessao } from './acoes.js';
import { montarPlanoDoDia } from '../core/plano.js';
import { proporcaoRecuperacao, metaDeRecuperacao } from '../core/stats.js';
import { duracaoBR, nomeDia, dataBR, maiuscula } from '../core/tempo.js';
import { folhasAtivas } from '../core/prioridade.js';
import { questoesParaRefazer, treinavel } from '../core/questoes.js';
import { abrirTreino } from './questoes.js';

export function render(app) {
  const d = dados(app);
  const erros = questoesParaRefazer(d.questoes, d.hoje);
  const plano = montarPlanoDoDia({ hoje: d.hoje, temas: d.temas, disciplinas: d.disciplinas, cfg: d.cfg, minutosFeitos: d.feitoHoje, agenda: d.agenda, erros, confusoes: d.confusoes });
  const comQuestoes = new Set(d.questoes.filter(treinavel).flatMap((q) => q.temas || []));
  const prova = textoDaProva(d);
  const prop = proporcaoRecuperacao(d.sessoes, d.hoje, d.cfg);
  const meta = metaDeRecuperacao(d.horizonte.dias, d.cfg);
  const semEdital = folhasAtivas(d.temas).length === 0;
  const emAndamento = d.cronometro;

  const resumo = h('section', { class: 'cartao' },
    h('div', { class: 'cabecalho-cartao' },
      h('h2', null, maiuscula(`${nomeDia(d.hoje, true)}, ${dataBR(d.hoje)}`)),
      h('button', { class: 'botao', type: 'button', onclick: () => dialogoSessao(app) }, 'Lançar sessão')),
    h('div', { class: 'resumo-dia' },
      h('div', { class: 'medida' }, h('span', { class: 'rot' }, 'Feito hoje'), h('span', { class: 'valor' }, duracaoBR(d.feitoHoje)),
        h('div', { class: 'medidor', role: 'img', 'aria-label': `${Math.round(d.feitoHoje)} de ${plano.disponivel} minutos` },
          h('i', { style: { width: `${plano.disponivel ? Math.min(100, (d.feitoHoje / plano.disponivel) * 100) : 0}%` } })),
        h('span', { class: 'nota' }, `de ${duracaoBR(plano.disponivel)} planejados${d.cfg.provisorio ? ' (provisório)' : ''}`)),
      h('div', { class: 'medida' }, h('span', { class: 'rot' }, 'Prova'), h('span', { class: 'valor' }, prova.valor), h('span', { class: 'nota' }, prova.nota)),
      h('div', { class: 'medida' }, h('span', { class: 'rot' }, 'Recuperação na semana'),
        h('span', { class: 'valor' }, prop.proporcao == null ? 'Sem dados' : `${Math.round(prop.proporcao * 100)}%`),
        prop.proporcao == null ? null : h('div', { class: 'medidor', role: 'img', 'aria-label': `Recuperação ${Math.round(prop.proporcao * 100)}%, meta ${Math.round(meta * 100)}%` },
          h('i', { style: { width: `${prop.proporcao * 100}%` } }), h('b', { style: { left: `${meta * 100}%` } })),
        h('span', { class: 'nota' }, `meta ${Math.round(meta * 100)}% do tempo; o resto é leitura`))));

  const partes = [resumo];
  if (d.simulado) partes.push(h('div', { class: 'aviso info' }, h('span', { class: 'cresce' }, 'Há um simulado em andamento: o tempo continua correndo.'), h('button', { class: 'botao pequeno', type: 'button', onclick: () => app.ir('questoes') }, 'Voltar à prova')));
  if (app.store.rascunhoDiscursiva()) partes.push(h('div', { class: 'aviso info' }, h('span', { class: 'cresce' }, 'Há uma discursiva em andamento.'), h('button', { class: 'botao pequeno', type: 'button', onclick: () => app.ir('questoes') }, 'Voltar ao texto')));
  if (d.treino) partes.push(h('div', { class: 'aviso info' }, h('span', { class: 'cresce' }, 'Há um treino de questões em andamento.'), h('button', { class: 'botao pequeno', type: 'button', onclick: () => abrirTreino(app, {}) }, 'Continuar treino')));
  if (d.cfg.provisorio && app.store.estado.pronto) {
    partes.push(h('div', { class: 'aviso' }, h('span', { class: 'cresce' }, 'As horas por dia são um valor provisório (10 horas por semana). Ajuste para o plano refletir a sua rotina.'),
      h('a', { class: 'botao pequeno', href: '#configuracoes' }, 'Ajustar horas')));
  }
  for (const a of plano.avisos) partes.push(h('div', { class: 'aviso' }, a));

  if (semEdital) {
    partes.push(vazio('Nenhum edital cadastrado',
      'O plano do dia sai dos temas do edital. Assim que a árvore do edital for gravada, as recomendações aparecem aqui. Enquanto isso, você já pode registrar sessões.',
      h('a', { class: 'botao', href: '#edital' }, 'Abrir Edital')));
    return h('div', { class: 'pilha' }, partes);
  }

  const lista = h('ol', { class: 'itens-plano' });
  plano.itens.forEach((item, i) => {
    const ativo = emAndamento && emAndamento.tipo === (item.tipo === 'erros' ? 'questoes' : item.tipo) && item.temaIds.every((id) => (emAndamento.temaIds || []).includes(id));
    lista.append(h('li', { class: 'item-plano' },
      h('span', { class: 'ordem' }, String(i + 1)),
      h('div', null,
        h('div', { class: 'meta' }, pilulaTipo(item.tipo), h('span', { class: 'num pequeno suave' }, duracaoBR(item.minutos)),
          item.fixado ? h('span', { class: 'pilula' }, 'fixado') : null),
        h('div', { class: 'titulo' }, item.tipo === 'erros' ? 'Questões para refazer' : tituloDosTemas(item.temaIds, d)),
        h('div', { class: 'motivo' }, [contextoDoTema(item.temaIds[0], d), item.motivo].filter(Boolean).join(' · '))),
      h('div', { class: 'fila', style: { 'justify-content': 'flex-end' } },
        item.tipo !== 'erros' && item.tipo !== 'teoria' && item.temaIds.some((id) => comQuestoes.has(id))
          ? h('button', { class: 'botao', type: 'button', onclick: () => abrirTreino(app, { temaIds: item.temaIds.filter((id) => comQuestoes.has(id)) }) }, 'Questões') : null,
        item.tipo === 'erros'
          ? h('button', { class: ['botao', i === 0 ? 'primario' : ''], type: 'button', onclick: () => abrirTreino(app, { soVencidas: true }) }, d.treino ? 'Continuar treino' : 'Treinar')
          : (ativo
            ? h('a', { class: 'botao', href: '#sessao' }, 'Em andamento')
            : h('button', { class: ['botao', i === 0 && !emAndamento ? 'primario' : ''], type: 'button', disabled: Boolean(emAndamento),
              title: emAndamento ? 'Conclua a sessão em andamento antes de iniciar outra' : null,
              onclick: () => iniciarCronometro(app, { tipo: item.tipo, temaIds: item.temaIds }) }, 'Iniciar')))));
  });

  let corpo;
  if (plano.itens.length) corpo = h('section', { class: 'cartao justo' }, lista);
  else if (plano.disponivel === 0) corpo = vazio('Hoje não há tempo planejado', 'Nas Configurações este dia da semana está com zero minutos.');
  else if (plano.orcamento < d.cfg.plano.blocoMinimo) corpo = vazio('Tempo de hoje cumprido', `Você já estudou ${duracaoBR(d.feitoHoje)} hoje. O que ficou pendente volta amanhã, por prioridade.`);
  else corpo = vazio('Nada pendente para hoje', 'Não há revisões vencidas nem temas novos a iniciar.');
  partes.push(h('div', { class: 'pilha-curta' },
    h('div', { class: 'fila entre' }, h('h2', null, 'Plano de hoje'),
      h('span', { class: 'suave pequeno num' }, `${duracaoBR(plano.usado)} planejados · ${duracaoBR(plano.livre)} livres`)),
    corpo));
  return h('div', { class: 'pilha' }, partes);
}
