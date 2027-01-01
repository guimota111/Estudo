// Estado do app no navegador: assina as coleções, guarda uma cópia em memória e serializa as gravações.
// Regra: nada é gravado ao carregar a página. Toda gravação parte de uma ação do usuário
// e só depois de o servidor confirmar a leitura (senão um banco "vazio" poderia ser só cache).
import { configEfetiva, ESQUEMA } from '../core/config.js';
import { situacaoDoEsquema } from '../core/migracoes.js';
import { diaSP, mesDe, somarMeses } from '../core/tempo.js';
import { COLECOES_FIXAS, colecaoDoMes, colecaoDeTentativas, colecaoDeQuestoes } from './repositorio.js';

const TEMPO_LIMITE_MS = 10_000;

export function criarStore(adaptador, { agora = () => new Date() } = {}) {
  const estado = {
    semBanco: !adaptador,
    pronto: false, // todas as coleções fixas confirmadas pelo servidor
    lento: false, // passou do tempo limite sem confirmação
    erro: null, // erro terminal de assinatura
    salvando: 0,
    erroAoSalvar: null,
    colecoes: Object.fromEntries(COLECOES_FIXAS.map((c) => [c, {}])),
    sessoes: new Map(), // id → sessão, de todos os meses carregados
    tentativasPorDia: new Map(), // dia → { dia, mes, itens: [...] }
    questoes: new Map(), // id → questão, de todos os cadernos carregados
    cadernosCarregados: new Set(),
    questoesCarregadas: false,
    historicoCarregado: false,
  };
  const confirmadas = new Set();
  const ouvintes = new Set();
  const cancelar = [];
  const filas = new Map();
  let agendado = false;

  function avisar() {
    if (agendado) return;
    agendado = true;
    queueMicrotask(() => { agendado = false; for (const fn of ouvintes) fn(estado); });
  }

  // Famílias divididas por mês: os dois meses mais recentes ficam assinados; o resto é lido sob demanda.
  const familias = {
    sessoes: {
      caminho: colecaoDoMes, assinados: new Set(), confirmados: new Set(),
      receber(mes, docs) {
        for (const [id, s] of estado.sessoes) if (s.mes === mes && !(id in docs)) estado.sessoes.delete(id);
        for (const [id, s] of Object.entries(docs)) estado.sessoes.set(id, { ...s, id, mes });
      },
    },
    tentativas: {
      caminho: colecaoDeTentativas, assinados: new Set(), confirmados: new Set(),
      receber(mes, docs) {
        for (const [dia, d] of estado.tentativasPorDia) if (d.mes === mes && !(dia in docs)) estado.tentativasPorDia.delete(dia);
        for (const [dia, d] of Object.entries(docs)) estado.tentativasPorDia.set(dia, { ...d, dia, mes });
      },
    },
  };

  function assinarMes(nome, mes) {
    const f = familias[nome];
    if (!adaptador || f.assinados.has(mes)) return;
    f.assinados.add(mes);
    cancelar.push(adaptador.assinar(f.caminho(mes), ({ docs, confirmado }) => {
      f.receber(mes, docs);
      if (confirmado) f.confirmados.add(mes);
      avisar();
    }, (e) => { estado.erro = e; avisar(); }));
  }

  /** Meses antigos: lidos uma vez, em segundo plano (só as estatísticas precisam deles). */
  async function carregarHistorico() {
    if (!adaptador || estado.historicoCarregado) return;
    let completo = true;
    for (const [nome, f] of Object.entries(familias)) {
      const meses = Object.keys(estado.colecoes[nome]).filter((m) => !f.assinados.has(m)).sort();
      for (const mes of meses) {
        if (f.confirmados.has(mes)) continue;
        try {
          const { docs, confirmado } = await adaptador.lerColecao(f.caminho(mes));
          f.receber(mes, docs);
          if (confirmado) f.confirmados.add(mes); else completo = false;
        } catch (e) { completo = false; }
      }
    }
    estado.historicoCarregado = completo;
    avisar();
  }

  /** Questões: cada caderno é lido uma vez por abertura da página; depois disso valem as gravações locais. */
  let carregandoQuestoes = false;
  async function carregarQuestoes() {
    if (!adaptador || carregandoQuestoes) return;
    carregandoQuestoes = true;
    try {
      let completo = true;
      for (const id of Object.keys(estado.colecoes.cadernos).sort()) {
        if (estado.cadernosCarregados.has(id)) continue;
        try {
          const { docs, confirmado } = await adaptador.lerColecao(colecaoDeQuestoes(id));
          for (const [qid, q] of Object.entries(docs)) estado.questoes.set(qid, { ...q, id: qid, cadernoId: id });
          if (confirmado) estado.cadernosCarregados.add(id); else completo = false;
          avisar();
        } catch (e) { completo = false; }
      }
      estado.questoesCarregadas = completo;
    } finally {
      carregandoQuestoes = false;
      avisar();
    }
  }

  function iniciar() {
    if (!adaptador) { avisar(); return; }
    const relogio = setTimeout(() => { if (!estado.pronto) { estado.lento = true; avisar(); } }, TEMPO_LIMITE_MS);
    for (const caminho of COLECOES_FIXAS) {
      cancelar.push(adaptador.assinar(caminho, ({ docs, confirmado }) => {
        estado.colecoes[caminho] = docs;
        if (confirmado) confirmadas.add(caminho);
        if (!estado.pronto && confirmadas.size === COLECOES_FIXAS.length) {
          estado.pronto = true;
          estado.lento = false;
          clearTimeout(relogio);
        }
        if (caminho === 'cadernos' && confirmado) carregarQuestoes();
        avisar();
      }, (e) => { estado.erro = e; clearTimeout(relogio); avisar(); }));
    }
    const mesAtual = mesDe(diaSP(agora()));
    for (const nome of Object.keys(familias)) {
      assinarMes(nome, mesAtual);
      assinarMes(nome, somarMeses(mesAtual, -1));
    }
  }

  function exigirPronto() {
    if (estado.semBanco) throw new Error('Esta visualização não tem acesso ao banco de dados. Abra o artefato na sua conta do Claude.');
    if (!estado.pronto) throw new Error('Os dados ainda estão carregando. Espere a confirmação do servidor e tente de novo.');
    const esquema = situacaoDoEsquema(estado.colecoes.config.meta);
    if (esquema.situacao === 'migrar') throw new Error('Os dados precisam ser migrados antes de gravar. Abra Configurações.');
    if (esquema.situacao === 'app_antigo') throw new Error('Os dados foram gravados por uma versão mais nova do app. Recarregue a página.');
  }

  /** Uma gravação por vez em cada documento. */
  function enfileirar(chave, tarefa) {
    const anterior = filas.get(chave) || Promise.resolve();
    const atual = anterior.catch(() => {}).then(tarefa);
    filas.set(chave, atual);
    estado.salvando += 1;
    avisar();
    return atual.then(
      (v) => { estado.salvando -= 1; estado.erroAoSalvar = null; avisar(); return v; },
      (e) => { estado.salvando -= 1; estado.erroAoSalvar = mensagemDeErro(e); avisar(); throw new Error(estado.erroAoSalvar); },
    );
  }

  async function garantirMeta() {
    if (estado.colecoes.config.meta) return;
    const meta = { esquema: ESQUEMA, criadoEm: agora().toISOString() };
    estado.colecoes.config = { ...estado.colecoes.config, meta };
    await enfileirar('config/meta', () => adaptador.gravar('config', 'meta', meta));
  }

  async function gravar(colecao, id, doc) {
    exigirPronto();
    await garantirMeta();
    return enfileirar(`${colecao}/${id}`, () => adaptador.gravar(colecao, id, doc));
  }

  async function apagar(colecao, id) {
    exigirPronto();
    return enfileirar(`${colecao}/${id}`, () => adaptador.apagar(colecao, id));
  }

  async function garantirIndice(nome, id, doc) {
    if (!estado.colecoes[nome][id]) {
      estado.colecoes[nome] = { ...estado.colecoes[nome], [id]: doc };
      await gravar(nome, id, doc);
    }
  }

  const lista = (colecao) => Object.entries(estado.colecoes[colecao] || {}).map(([id, d]) => ({ ...d, id }));

  const api = {
    estado,
    adaptador,
    iniciar,
    carregarHistorico,
    carregarQuestoes,
    aoMudar(fn) { ouvintes.add(fn); return () => ouvintes.delete(fn); },
    encerrar() { for (const c of cancelar) try { c(); } catch (e) { /* já cancelado */ } },

    // Leitura
    cfg: () => configEfetiva(estado.colecoes.config.app),
    configSalva: () => estado.colecoes.config.app || null,
    meta: () => estado.colecoes.config.meta || null,
    esquema: () => situacaoDoEsquema(estado.colecoes.config.meta),
    cronometro: () => estado.colecoes.config.cronometro || null,
    treino: () => estado.colecoes.config.treino || null,
    simulado: () => estado.colecoes.config.simulado || null,
    rascunhoDiscursiva: () => estado.colecoes.config.discursiva || null,
    simulados: () => lista('simulados'),
    discursivas: () => lista('discursivas'),
    editais: () => lista('editais'),
    disciplinas: () => lista('disciplinas'),
    temas: () => lista('temas'),
    agenda: () => lista('agenda'),
    cadernos: () => lista('cadernos'),
    materiais: () => lista('materiais'),
    confusoes: () => estado.colecoes.config.confusoes?.pares || [],
    sessoes: () => [...estado.sessoes.values()],
    questoes: () => [...estado.questoes.values()],
    tentativas: () => [...estado.tentativasPorDia.values()].flatMap((d) => d.itens || []),
    podeGravar() { try { exigirPronto(); return true; } catch (e) { return false; } },
    motivoSemGravar() { try { exigirPronto(); return null; } catch (e) { return e.message; } },

    // Gravação
    gravar,
    apagar,
    async salvarConfig(parcial) {
      const atual = estado.colecoes.config.app || {};
      // "provisorio" se refere às horas por dia: só deixa de valer quando o usuário salva as próprias horas.
      const novo = { ...atual, ...parcial, provisorio: parcial.minutosPorDia ? false : (atual.provisorio ?? true), atualizadoEm: agora().toISOString() };
      if (parcial.minutosPorDia) {
        const antes = JSON.stringify(configEfetiva(atual).minutosPorDia);
        if (antes !== JSON.stringify(parcial.minutosPorDia) || !(atual.historicoHoras || []).length) {
          const hoje = diaSP(agora());
          const hist = (atual.historicoHoras || []).filter((h) => h.desde !== hoje);
          // O primeiro registro guarda também o que valia antes, para não reescrever o passado.
          if (!hist.length && atual.minutosPorDia) hist.push({ desde: '2000-01-01', minutosPorDia: atual.minutosPorDia });
          hist.push({ desde: hoje, minutosPorDia: parcial.minutosPorDia });
          novo.historicoHoras = hist;
        }
      }
      return gravar('config', 'app', novo);
    },
    salvarCronometro: (doc) => gravar('config', 'cronometro', doc),
    apagarCronometro: () => apagar('config', 'cronometro'),
    salvarTreino: (doc) => gravar('config', 'treino', doc),
    apagarTreino: () => apagar('config', 'treino'),
    salvarSimulado: (doc) => gravar('config', 'simulado', doc),
    apagarSimulado: () => apagar('config', 'simulado'),
    salvarRegistroDeSimulado: (doc) => gravar('simulados', doc.id, doc),
    apagarRegistroDeSimulado: (id) => apagar('simulados', id),
    salvarRascunhoDiscursiva: (doc) => gravar('config', 'discursiva', doc),
    apagarRascunhoDiscursiva: () => apagar('config', 'discursiva'),
    salvarDiscursiva: (doc) => gravar('discursivas', doc.id, doc),
    apagarDiscursiva: (id) => apagar('discursivas', id),
    salvarTema: (t) => gravar('temas', t.id, t),
    salvarDisciplina: (d) => gravar('disciplinas', d.id, d),
    salvarEdital: (e) => gravar('editais', e.id, e),
    salvarAgenda: (a) => gravar('agenda', a.id, a),
    salvarMaterial: (m) => gravar('materiais', m.id, m),
    apagarMaterial: (id) => apagar('materiais', id),
    salvarConfusoes: (pares) => gravar('config', 'confusoes', { pares }),
    apagarAgenda: (id) => apagar('agenda', id),

    async salvarSessao(sessao, mesAnterior = null) {
      exigirPronto();
      await garantirIndice('sessoes', sessao.mes, { mes: sessao.mes });
      assinarMes('sessoes', sessao.mes);
      await gravar(colecaoDoMes(sessao.mes), sessao.id, sessao);
      if (mesAnterior && mesAnterior !== sessao.mes) await apagar(colecaoDoMes(mesAnterior), sessao.id);
      estado.sessoes.set(sessao.id, sessao);
      avisar();
    },
    async apagarSessao(sessao) {
      await apagar(colecaoDoMes(sessao.mes), sessao.id);
      estado.sessoes.delete(sessao.id);
      avisar();
    },

    /** Acrescenta tentativas aos documentos dos dias correspondentes (um documento por dia). */
    async registrarTentativas(novas) {
      exigirPronto();
      const porDia = new Map();
      for (const t of novas) porDia.set(t.dia, [...(porDia.get(t.dia) || []), t]);
      for (const [dia, itens] of porDia) {
        const mes = mesDe(dia);
        await garantirIndice('tentativas', mes, { mes });
        assinarMes('tentativas', mes);
        const atual = estado.tentativasPorDia.get(dia) || { dia, mes, itens: [] };
        const ids = new Set(itens.map((t) => t.id));
        const doc = { dia, mes, itens: [...(atual.itens || []).filter((t) => !ids.has(t.id)), ...itens] };
        estado.tentativasPorDia.set(dia, doc);
        await gravar(colecaoDeTentativas(mes), dia, doc);
      }
      avisar();
    },

    async salvarCaderno(c) {
      estado.cadernosCarregados.add(c.id);
      estado.colecoes.cadernos = { ...estado.colecoes.cadernos, [c.id]: c };
      await gravar('cadernos', c.id, c);
    },
    async salvarQuestao(q) {
      exigirPronto();
      if (!estado.colecoes.cadernos[q.cadernoId]) throw new Error('A questão aponta para um caderno que não existe.');
      estado.questoes.set(q.id, q);
      avisar();
      await gravar(colecaoDeQuestoes(q.cadernoId), q.id, q);
    },
    async apagarQuestao(q) {
      await apagar(colecaoDeQuestoes(q.cadernoId), q.id);
      estado.questoes.delete(q.id);
      avisar();
    },
    /** Apaga um caderno e todas as suas questões. As tentativas já registradas ficam nas estatísticas. */
    async apagarCaderno(id) {
      exigirPronto();
      for (const q of [...estado.questoes.values()].filter((x) => x.cadernoId === id)) {
        await apagar(colecaoDeQuestoes(id), q.id);
        estado.questoes.delete(q.id);
      }
      await apagar('cadernos', id);
      avisar();
    },
  };
  return api;
}

export function mensagemDeErro(e) {
  const codigo = e && e.code;
  if (codigo === 'quota_exceeded') return 'O banco de dados está cheio. Nada foi gravado. Faça um backup e apague dados antigos.';
  if (codigo === 'resource_exhausted') return 'Muitas gravações em pouco tempo. Espere alguns segundos e tente de novo.';
  if (codigo === 'unavailable') return 'O servidor não respondeu. Verifique a conexão e tente de novo.';
  if (codigo === 'revoked' || codigo === 'not_granted') return 'Esta visualização perdeu o acesso ao banco de dados. Recarregue a página.';
  if (codigo === 'invalid_argument') return 'O servidor recusou a gravação (dado inválido ou sem permissão).';
  return (e && e.message) || 'Não foi possível gravar.';
}
