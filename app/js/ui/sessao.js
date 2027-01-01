// Tela Sessão: cronômetro (guardado no banco) ou lançamento manual, e as sessões recentes.
import { h, vazio, segmentado, campo } from './dom.js';
import { dados, tituloDosTemas, pilulaTipo, escolherTemas } from './comum.js';
import { iniciarCronometro, pausarCronometro, retomarCronometro, atualizarCronometro, descartarCronometro, concluirSessao, dialogoSessao, apagarSessao, OPCOES_TIPO } from './acoes.js';
import { diaSP, horaSP, dataBR, duracaoBR } from '../core/tempo.js';

// Rascunho da próxima sessão: fica na memória da página enquanto ela está aberta.
export const rascunho = { tipo: 'teoria', temaIds: [], material: '' };

function etiquetasDeTemas(ids, d, aoRemover) {
  const validos = ids.filter((id) => d.temaPorId.has(id));
  if (!validos.length) return h('span', { class: 'suave pequeno' }, 'Nenhum tema escolhido');
  return h('div', { class: 'etiquetas' }, validos.map((id) => h('span', { class: 'etiqueta' },
    h('span', null, d.temaPorId.get(id).titulo),
    h('button', { type: 'button', 'aria-label': `Remover ${d.temaPorId.get(id).titulo}`, onclick: () => aoRemover(id) }, '×'))));
}

function cartaoCronometro(app, d) {
  const c = d.cronometro;
  const rodando = c.estado === 'rodando';
  const finalizando = c.estado === 'finalizando';
  const rotuloEstado = rodando ? 'Em andamento' : (finalizando ? 'Aguardando registro' : 'Pausado');
  const material = h('input', { type: 'text', id: 'cron-material', value: c.material || '', placeholder: 'Livro, aula, PDF…', list: 'lista-materiais',
    onchange: (e) => atualizarCronometro(app, { material: e.target.value.trim() }) });
  const notas = h('textarea', { id: 'cron-notas', rows: 2, onchange: (e) => atualizarCronometro(app, { notas: e.target.value }) }, c.notas || '');
  return h('section', { class: 'cartao pilha' },
    h('div', { class: 'fila entre' },
      h('div', { class: 'pilha-curta' },
        h('span', { class: ['pilula', rodando ? 'ok' : 'alerta'] }, rotuloEstado),
        h('div', { class: 'relogio', id: 'relogio', role: 'timer', 'aria-label': 'Tempo de estudo' }, app.tempoDoCronometro(c)),
        h('span', { class: 'suave pequeno' }, `Começou às ${horaSP(c.inicio)} de ${dataBR(diaSP(c.inicio))}. O tempo fica salvo mesmo se você fechar a página.`)),
      h('div', { class: 'fila' },
        finalizando ? null : (rodando
          ? h('button', { class: 'botao grande', type: 'button', onclick: () => pausarCronometro(app) }, 'Pausar')
          : h('button', { class: 'botao grande', type: 'button', onclick: () => retomarCronometro(app) }, 'Retomar')),
        h('button', { class: 'botao grande primario', type: 'button', onclick: () => concluirSessao(app) }, finalizando ? 'Registrar sessão' : 'Concluir'))),
    h('div', { class: 'pilha-curta' }, h('span', { class: 'rotulo' }, 'Tipo'),
      segmentado(OPCOES_TIPO, c.tipo, (v) => atualizarCronometro(app, { tipo: v }), 'Tipo de sessão')),
    h('div', { class: 'pilha-curta' }, h('span', { class: 'rotulo' }, 'Temas'),
      etiquetasDeTemas(c.temaIds || [], d, (id) => atualizarCronometro(app, { temaIds: c.temaIds.filter((x) => x !== id) })),
      h('div', null, h('button', { class: 'botao pequeno', type: 'button', onclick: async () => { const r = await escolherTemas(app, c.temaIds || []); if (r) atualizarCronometro(app, { temaIds: r }); } }, 'Escolher temas'))),
    h('div', { class: 'campos' }, campo('Material', material), campo('Notas', notas)),
    h('div', null, h('button', { class: 'botao fantasma perigo', type: 'button', onclick: () => descartarCronometro(app) }, 'Descartar sessão')));
}

function cartaoNova(app, d) {
  const sugestaoDoTipo = { teoria: 'Primeiro contato: um tema por vez. Ao concluir, o app pede a recuperação.', revisao: 'Revisar é recordar de memória ou responder questões. Consulte o material só depois de tentar.', questoes: 'Questões de um ou mais temas parecidos.', discursiva: 'Texto de até 30 linhas, com tempo.', simulado: 'Prova completa ou parcial, com o tempo da prova.' };
  const dica = h('p', { class: 'suave pequeno' }, sugestaoDoTipo[rascunho.tipo]);
  return h('section', { class: 'cartao pilha' },
    h('h2', null, 'Nova sessão'),
    h('div', { class: 'pilha-curta' }, h('span', { class: 'rotulo' }, 'Tipo'),
      segmentado(OPCOES_TIPO, rascunho.tipo, (v) => { rascunho.tipo = v; dica.textContent = sugestaoDoTipo[v]; }, 'Tipo de sessão'), dica),
    h('div', { class: 'pilha-curta' }, h('span', { class: 'rotulo' }, 'Temas'),
      etiquetasDeTemas(rascunho.temaIds, d, (id) => { rascunho.temaIds = rascunho.temaIds.filter((x) => x !== id); app.redesenhar(); }),
      h('div', null, h('button', { class: 'botao pequeno', type: 'button', onclick: async () => { const r = await escolherTemas(app, rascunho.temaIds); if (r) { rascunho.temaIds = r; app.redesenhar(); } } }, 'Escolher temas'))),
    campo('Material', h('input', { type: 'text', id: 'nova-material', value: rascunho.material, placeholder: 'Livro, aula, PDF…', list: 'lista-materiais', oninput: (e) => { rascunho.material = e.target.value; } })),
    h('div', { class: 'fila' },
      h('button', { class: 'botao grande primario', type: 'button', onclick: async () => {
        await iniciarCronometro(app, { tipo: rascunho.tipo, temaIds: rascunho.temaIds, material: rascunho.material.trim() });
        if (app.store.cronometro()) { rascunho.temaIds = []; rascunho.material = ''; }
      } }, 'Iniciar cronômetro'),
      h('button', { class: 'botao grande', type: 'button', onclick: () => dialogoSessao(app, { tipo: rascunho.tipo, temaIds: rascunho.temaIds }) }, 'Lançar manualmente')));
}

function listaRecentes(app, d) {
  const recentes = [...d.sessoes].sort((a, b) => (a.inicio < b.inicio ? 1 : -1)).slice(0, 20);
  if (!recentes.length) return vazio('Nenhuma sessão registrada', 'As sessões salvas aparecem aqui, com o tempo e os temas de cada uma.');
  return h('section', { class: 'cartao justo' }, h('ul', { class: 'lista' }, recentes.map((s) => h('li', null,
    h('div', { class: 'cresce' },
      h('div', { class: 'fila' }, pilulaTipo(s.tipo), h('strong', { class: 'num' }, duracaoBR(s.minutos)),
        h('span', { class: 'suave pequeno num' }, `${dataBR(diaSP(s.inicio), true)} às ${horaSP(s.inicio)}`),
        s.origem === 'manual' ? h('span', { class: 'suave pequeno' }, 'lançada à mão') : null),
      h('div', null, tituloDosTemas(s.temaIds, d)),
      s.material || s.notas ? h('div', { class: 'suave pequeno' }, [s.material, s.notas].filter(Boolean).join(' · ')) : null),
    h('div', { class: 'fila' },
      h('button', { class: 'botao pequeno', type: 'button', onclick: () => dialogoSessao(app, { sessao: s }) }, 'Editar'),
      h('button', { class: 'botao pequeno perigo', type: 'button', onclick: () => apagarSessao(app, s) }, 'Apagar'))))));
}

export function render(app) {
  const d = dados(app);
  return h('div', { class: 'pilha' },
    d.cronometro ? cartaoCronometro(app, d) : cartaoNova(app, d),
    h('div', { class: 'pilha-curta' }, h('h2', null, 'Sessões recentes'), listaRecentes(app, d)));
}
