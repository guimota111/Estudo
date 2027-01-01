// Teste de fumaça da interface: serve app/ em localhost (modo local, dados só em memória),
// percorre as telas e faz o fluxo de sessão. Uso: node scripts/fumaca.mjs [pasta-das-capturas]
import http from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { documentosDoEdital } from '../app/js/core/edital.js';
import { sessaoManual, aplicarSessaoAosTemas } from '../app/js/core/sessao.js';
import { configEfetiva } from '../app/js/core/config.js';
import { diaSP, somarDias } from '../app/js/core/tempo.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const saida = resolve(process.argv[2] || 'capturas');
mkdirSync(saida, { recursive: true });
const raiz = resolve('app');
const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
const servidor = http.createServer((req, res) => {
  const caminho = join(raiz, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
  if (!caminho.startsWith(raiz) || !existsSync(caminho)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TIPOS[extname(caminho)] || 'application/octet-stream' });
  res.end(readFileSync(caminho));
}).listen(0);
const base = `http://localhost:${servidor.address().port}/`;

// Dados de teste (não são dados do usuário): o edital proposto e algumas sessões fictícias.
function dadosDeTeste() {
  const cfg = configEfetiva({ minutosPorDia: Array(7).fill(120), provisorio: false });
  const { docs } = documentosDoEdital(JSON.parse(readFileSync('seed/edital-2014.json', 'utf8')));
  let temas = docs.temas;
  const hoje = diaSP(new Date());
  const colecoes = { config: { meta: { esquema: 1 }, app: { minutosPorDia: Array(7).fill(120), provisorio: false } }, editais: {}, disciplinas: {}, temas: {}, agenda: {}, sessoes: {} };
  const plano = [
    [-9, 'teoria', 'e2014-ml-4-a', 50, { acertos: 4, total: 5 }], [-8, 'teoria', 'e2014-ml-4-b', 50, { faixa: 'good' }],
    [-7, 'revisao', 'e2014-ml-4-a', 20, { acertos: 5, total: 5 }], [-6, 'teoria', 'e2014-ml-4-c', 60, { faixa: 'hard' }],
    [-5, 'revisao', 'e2014-ml-4-b', 15, { faixa: 'again' }], [-4, 'teoria', 'e2014-pen-1-1', 45, { acertos: 3, total: 5 }],
    [-3, 'questoes', 'e2014-ml-4-a', 30, { acertos: 9, total: 10 }], [-2, 'teoria', 'e2014-pp-3-1', 70, null], [-1, 'teoria', 'e2014-ml-3-e', 90, { faixa: 'easy' }],
  ];
  plano.forEach(([delta, tipo, temaId, minutos, resultado], i) => {
    const s = sessaoManual({ id: `teste${i}`, dia: somarDias(hoje, delta), hora: '19:30', minutos, tipo, temaIds: [temaId] }, new Date());
    const mudados = aplicarSessaoAosTemas(s, { resultados: resultado ? { [temaId]: resultado } : {}, marcarEstudado: { [temaId]: Boolean(resultado) } }, temas, cfg, { fuzz: false });
    temas = temas.map((t) => mudados.find((m) => m.id === t.id) || t);
    colecoes.sessoes[s.mes] = { mes: s.mes };
    (colecoes[`sessoes/${s.mes}/itens`] ||= {})[s.id] = s;
  });
  for (const e of docs.editais) colecoes.editais[e.id] = e;
  for (const d of docs.disciplinas) colecoes.disciplinas[d.id] = d;
  for (const t of temas) colecoes.temas[t.id] = t;
  return colecoes;
}

const erros = [];
const navegador = await chromium.launch();
async function abrir({ largura, altura, tema, dados, escala = 1 }) {
  const contexto = await navegador.newContext({ viewport: { width: largura, height: altura }, colorScheme: tema, deviceScaleFactor: escala, timezoneId: 'America/Sao_Paulo', locale: 'pt-BR' });
  const pagina = await contexto.newPage();
  pagina.on('console', (m) => { if (m.type() === 'error') erros.push(`console: ${m.text()}`); });
  pagina.on('pageerror', (e) => erros.push(`erro: ${e.message}`));
  await pagina.addInitScript((d) => {
    window.__DADOS_DE_TESTE__ = d;
    // IA simulada para o teste: separa itens "N texto", classifica no primeiro tema e explica com texto fixo.
    window.__IA_DE_TESTE__ = async (prompt) => {
      window.__CHAMADAS_IA__ = (window.__CHAMADAS_IA__ || 0) + 1;
      const trechoDoPedido = () => { const m = /<<<TRECHO id=(\S+)\n([\s\S]*?)\nTRECHO>>>/.exec(prompt); return { id: m[1], texto: m[2] }; };
      const palavras = (t, de, n) => t.split(/\s+/).slice(de, de + n).join(' ');
      if (prompt.includes('RESPOSTA_DO_ESTUDANTE')) {
        const t = trechoDoPedido();
        return { text: JSON.stringify({ acertos: ['Ponto certo de teste.'], lacunas: [{ ponto: 'Lacuna de teste.', citacao: palavras(t.texto, 0, 10) }, { ponto: 'Lacuna sem base.', citacao: 'citação inventada pela IA simulada, fora do material' }], erros: [], material_insuficiente: false }), truncated: false };
      }
      if (prompt.includes('contestou o gabarito')) return { text: 'Parecer: {"veredito":"material_nao_resolve","justificativa":"O trecho não permite decidir (teste).","citacao":""}', truncated: false };
      if (prompt.includes('Você não conhece o gabarito')) {
        const n = [...prompt.matchAll(/^#(\d+) \(/gm)].length;
        return { text: JSON.stringify(Array.from({ length: n }, (_, i) => ({ indice: i + 1, resposta: 'C', resolvivel: true }))), truncated: false };
      }
      if (prompt.includes('<<<TRECHOS')) {
        const id = prompt.split('<<<TEMAS')[1].trim().split(' | ')[0];
        const n = [...prompt.split('<<<TRECHOS')[1].matchAll(/^#(\d+):/gm)].length;
        return { text: JSON.stringify(Array.from({ length: n }, (_, i) => ({ indice: i + 1, temas: [id] }))), truncated: false };
      }
      if (prompt.includes('<<<TRECHO id=') && prompt.includes('Escreva ')) {
        const t = trechoDoPedido();
        const base = { formato: 'certo_errado', alternativas: [], explicacao: 'Explicação de teste escrita pela IA simulada.', trechoId: t.id };
        return { text: JSON.stringify([
          { ...base, enunciado: 'Item gerado de teste número um, com citação literal.', gabarito: 'C', citacao: palavras(t.texto, 0, 9) },
          { ...base, enunciado: 'Item gerado de teste número dois, que a verificação vai contrariar.', gabarito: 'E', citacao: palavras(t.texto, 3, 9) },
          { ...base, enunciado: 'Item gerado de teste número três, com citação que não existe.', gabarito: 'C', citacao: 'esta frase não aparece em nenhum lugar do material enviado' },
          { ...base, enunciado: 'Item gerado de teste número quatro, que sempre traz uma pista.', gabarito: 'C', citacao: palavras(t.texto, 1, 9) },
        ]) + '\nEspero ter ajudado.', truncated: false };
      }
      if (prompt.includes('<<<PROVA')) {
        const corpo = prompt.split('<<<PROVA')[1].split('PROVA>>>')[0];
        const itens = [...corpo.matchAll(/^(\d{1,3}) (.+)$/gm)].map((m) => ({ numero: Number(m[1]), formato: 'certo_errado', textoBase: '', enunciado: m[2], alternativas: [], gabarito: 'C' }));
        if (itens.length) itens[0].enunciado = 'Enunciado reescrito pela IA, diferente do original.';
        return { text: 'Segue a lista:\n' + JSON.stringify(itens), truncated: false };
      }
      if (prompt.includes('<<<TEMAS')) {
        const id = prompt.split('<<<TEMAS')[1].trim().split(' | ')[0];
        const numeros = [...prompt.split('<<<QUESTOES')[1].matchAll(/^#(\d+):/gm)].map((m) => Number(m[1]));
        return { text: JSON.stringify(numeros.map((n) => ({ numero: n, temas: [id, 'id-inventado'] }))), truncated: false };
      }
      return { text: 'Explicação de teste escrita pela IA simulada.', truncated: false };
    };
  }, dados);
  await pagina.goto(base);
  await pagina.waitForFunction(() => window.__app && window.__app.store.estado.pronto);
  return pagina;
}
const ir = async (pagina, rota) => { await pagina.evaluate((r) => window.__app.ir(r), rota); await pagina.waitForTimeout(150); };
const foto = (pagina, nome, inteira = true) => pagina.screenshot({ path: join(saida, `${nome}.png`), fullPage: inteira });
function afirmar(cond, msg) { if (!cond) { erros.push(`falhou: ${msg}`); console.log(`✗ ${msg}`); } else console.log(`✓ ${msg}`); }

// 1. Banco vazio: nada é gravado ao abrir, e todas as telas mostram estado vazio.
{
  const p = await abrir({ largura: 1280, altura: 800, tema: 'light', dados: {} });
  for (const rota of ['hoje', 'cronograma', 'sessao', 'edital', 'biblioteca', 'questoes', 'estatisticas', 'configuracoes']) {
    await ir(p, rota);
    afirmar(!(await p.locator('.aviso.critico').count()), `tela ${rota} abre sem erro com o banco vazio`);
  }
  const gravado = await p.evaluate(() => Object.keys(window.__app.store.adaptador.despejar()).length);
  afirmar(gravado === 0, 'abrir e navegar não grava nada no banco');
  await ir(p, 'hoje');
  await foto(p, 'vazio-hoje');
  await p.context().close();
}

// 2. Com dados: capturas no computador (claro) e no celular (escuro).
const dadosT = dadosDeTeste();
{
  const p = await abrir({ largura: 1280, altura: 860, tema: 'light', dados: dadosT });
  for (const rota of ['hoje', 'cronograma', 'sessao', 'edital', 'estatisticas', 'configuracoes']) {
    await ir(p, rota);
    if (rota === 'edital') await p.locator('details.disciplina').nth(7).locator('summary').click();
    await p.waitForTimeout(200);
    await foto(p, `pc-${rota}`);
    const largo = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    afirmar(!largo, `pc ${rota}: sem rolagem lateral`);
  }
  await ir(p, 'cronograma');
  await p.getByRole('button', { name: 'Mês' }).click();
  await foto(p, 'pc-cronograma-mes');
  await p.context().close();
}
{
  const p = await abrir({ largura: 390, altura: 780, tema: 'dark', dados: dadosT, escala: 2 });
  for (const rota of ['hoje', 'cronograma', 'sessao', 'edital', 'estatisticas', 'configuracoes']) {
    await ir(p, rota);
    if (rota === 'edital') await p.locator('details.disciplina').nth(7).locator('summary').click();
    await p.waitForTimeout(200);
    await foto(p, `cel-${rota}`, rota !== 'configuracoes');
    const largo = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    afirmar(!largo, `celular ${rota}: sem rolagem lateral`);
  }

  // 3. Registrar uma sessão no celular em até 3 toques: Sessão → Lançar manualmente → Salvar.
  const antes = await p.evaluate(() => window.__app.store.sessoes().length);
  await ir(p, 'hoje');
  await p.locator('#inferior a', { hasText: 'Sessão' }).click(); // 1
  await p.getByRole('button', { name: 'Lançar manualmente' }).click(); // 2
  await p.getByRole('button', { name: 'Salvar sessão' }).click(); // 3
  await p.waitForFunction((n) => window.__app.store.sessoes().length === n + 1, antes);
  afirmar(true, 'sessão registrada no celular em 3 toques');

  // 4. Cronômetro: iniciar pelo plano, "fechar a página" e recuperar o tempo, concluir com recuperação.
  await ir(p, 'hoje');
  await p.locator('.item-plano button', { hasText: 'Iniciar' }).first().click();
  await p.waitForFunction(() => window.__app.store.cronometro());
  await p.waitForTimeout(1200);
  const salvo = await p.evaluate(() => window.__app.store.adaptador.despejar());
  const c = salvo.config.cronometro;
  afirmar(c && c.estado === 'rodando' && c.segmentos[0].inicio, 'cronômetro em andamento fica gravado no banco');
  await p.context().close();

  // Reabrir "em outro aparelho" com o mesmo banco, 25 minutos depois de o cronômetro começar.
  c.segmentos[0].inicio = new Date(Date.now() - 25 * 60_000).toISOString();
  c.inicio = c.segmentos[0].inicio;
  const p2 = await abrir({ largura: 1280, altura: 860, tema: 'dark', dados: salvo });
  await ir(p2, 'sessao');
  const relogio = await p2.locator('#relogio').textContent();
  afirmar(/^25:0\d$/.test(relogio), `depois de fechar e reabrir, o cronômetro mostra o tempo decorrido (${relogio})`);
  await foto(p2, 'pc-cronometro-escuro');
  await p2.getByRole('button', { name: 'Pausar' }).click();
  await p2.getByRole('button', { name: 'Retomar' }).waitFor();
  await p2.getByRole('button', { name: 'Concluir' }).click();
  await p2.locator('dialog .opcao-faixa', { hasText: '75 a 89%' }).first().click();
  await p2.waitForTimeout(100);
  await foto(p2, 'pc-concluir', false);
  await p2.locator('dialog .dlg-pe .primario').click();
  await p2.waitForFunction(() => !window.__app.store.cronometro());
  const fim = await p2.evaluate(() => {
    const s = window.__app.store.sessoes().sort((a, b) => (a.criadaEm < b.criadaEm ? 1 : -1))[0];
    const t = window.__app.store.temas().find((x) => x.id === s.temaIds[0]);
    return { minutos: s.minutos, tipo: s.tipo, estado: t.estado, venceEm: t.venceEm, revisoes: t.revisoes.length };
  });
  afirmar(fim.minutos >= 25 && fim.minutos < 27, `sessão salva com o tempo do cronômetro (${fim.minutos} min)`);
  afirmar(fim.venceEm && fim.revisoes >= 1, `tema atualizado: ${fim.estado}, revisar em ${fim.venceEm}`);

  // 5. Estado manual e backup pelo repositório.
  await ir(p2, 'edital');
  await p2.locator('details.disciplina').nth(7).locator('summary').click();
  await p2.locator('details.disciplina[open] button.pilula').first().click();
  await p2.locator('dialog .segmentado button', { hasText: 'Consolidado' }).click();
  await p2.locator('dialog .dlg-pe .primario').click();
  await p2.waitForFunction(() => window.__app.store.temas().some((t) => t.estadoManual));
  afirmar(true, 'mudança manual de estado fica registrada como manual');
  await ir(p2, 'cronograma');
  await foto(p2, 'pc-cronograma-escuro');
  await p2.context().close();
}

// 6. Fase 2: importar prova (PDF, IA simulada e gabarito do arquivo), treinar e ver as estatísticas de acerto.
{
  const p = await abrir({ largura: 1280, altura: 900, tema: 'light', dados: dadosT });
  await ir(p, 'questoes');
  afirmar(await p.getByText('Nenhuma questão pronta para treino').count() === 1, 'banco vazio: treino mostra estado vazio');
  await p.getByRole('button', { name: 'Importar prova' }).click();

  // PDF com texto: usa o edital de 2014 baixado fora do repositório, se estiver disponível.
  const pdf = process.env.PDF_DE_TESTE;
  if (pdf && existsSync(pdf)) {
    await p.locator('#prova-arquivo').setInputFiles(pdf);
    await p.waitForFunction(() => /páginas, /.test(document.getElementById('info-prova')?.textContent || ''), null, { timeout: 60000 });
    const info = await p.locator('#info-prova').textContent();
    const tamanho = await p.locator('#prova-texto').inputValue();
    afirmar(/16 páginas/.test(info) && tamanho.length > 50000, `PDF lido no navegador (${info.trim()})`);
    afirmar(await p.locator('.aviso.critico', { hasText: 'escaneado' }).count() === 0, 'PDF com texto não é tratado como escaneado');
  } else console.log('· leitura de PDF não testada (defina PDF_DE_TESTE)');

  // Prova fictícia de teste, colada como texto.
  const itens = Array.from({ length: 12 }, (_, i) => `${i + 1} Item de teste número ${i + 1}, escrito só para conferir a importação do aplicativo.`);
  const prova = 'PROVA DE TESTE\nJulgue os itens a seguir.\n' + itens.join('\n') + '\n' + 'Fim da prova de teste. '.repeat(12);
  await p.locator('#imp-nome').fill('Prova de teste 2018');
  await p.locator('#imp-banca').fill('Banca de Teste');
  await p.locator('#imp-ano').fill('2018');
  await p.locator('#prova-texto').fill(prova);
  await p.locator('#gabarito-texto').fill('GABARITO\n1 C 2 E 3 C 4 X 5 E 6 C 7 C 8 E 9 C 10 E 11 C');
  await p.getByText('Gabarito lido: 11 respostas (1 a 11, 1 anulada)').waitFor();
  afirmar(true, 'gabarito lido do texto por código: 11 respostas, 1 anulada');
  await p.getByRole('button', { name: 'Separar com a IA' }).click();
  await p.getByText('Conferir: Prova de teste 2018').waitFor();
  afirmar(await p.locator('.conferencia').count() === 12, 'IA (simulada) separou 12 itens; conferência lado a lado aberta');
  afirmar(await p.locator('.pilula', { hasText: 'texto difere do original' }).count() === 1, 'item reescrito pela IA vem marcado como diferente do original');
  afirmar(await p.locator('#imp-1-gab').inputValue() === 'C' && await p.locator('#imp-2-gab').inputValue() === 'E', 'gabarito veio do arquivo, não da IA');
  afirmar(await p.locator('#imp-4-gab').inputValue() === 'X', 'questão anulada reconhecida');
  afirmar(await p.locator('#imp-12-gab').inputValue() === '', 'questão sem gabarito no arquivo fica sem gabarito');
  await p.locator('#imp-1-enun').fill(itens[0].slice(2));
  await p.getByRole('button', { name: /Sugerir temas com a IA/ }).click();
  await p.locator('.pilula', { hasText: 'tema sugerido pela IA' }).first().waitFor();
  await foto(p, 'pc-importar-conferir', false);
  await p.getByRole('button', { name: /^Salvar 12 questões$/ }).click();
  await p.waitForFunction(() => window.__app.store.questoes().length === 12);
  const salvas = await p.evaluate(() => window.__app.store.questoes().map((q) => ({ n: q.numero, s: q.situacao, g: q.gabarito, o: q.origem, t: q.temas })));
  const por = (n) => salvas.find((q) => q.n === n);
  afirmar(por(1).s === 'aprovada' && por(4).s === 'anulada' && por(4).g === null && por(12).s === 'rascunho' && por(12).g === null, 'situações ao salvar: aprovada, anulada e incompleta');
  afirmar(salvas.every((q) => q.o === 'prova_real' && q.t.length === 1 && !q.t.includes('id-inventado')), 'origem prova real; tema inventado pela IA foi descartado');
  await foto(p, 'pc-banco');

  // Treino: 10 prontas (12 − anulada − incompleta). Erra a primeira com certeza, acerta o resto.
  await p.getByRole('button', { name: 'Treinar', exact: true }).click();
  await p.locator('#tr-qtd').selectOption('10');
  await p.getByRole('button', { name: 'Começar treino' }).click();
  await p.locator('.opcao-resposta').first().waitFor();
  // O teste responde em segundos; recua o início em 6 minutos para o tempo do treino virar sessão.
  await p.evaluate(() => { const st = window.__app.store; return st.salvarTreino({ ...st.treino(), inicio: new Date(Date.now() - 6 * 60000).toISOString() }); });
  const gabaritoDe = async () => p.evaluate(() => { const t = window.__app.store.treino(); return t && !t.respondida ? window.__app.store.questoes().find((q) => q.id === t.atual)?.gabarito : null; });
  let passos = 0, primeira = true, voltou = false;
  while (passos++ < 40) {
    if (await p.getByRole('heading', { name: 'Resultado do treino' }).count()) break;
    const g = await gabaritoDe();
    if (!g) { await p.waitForTimeout(150); continue; }
    const errar = primeira;
    const alvo = (g === 'C') !== errar ? 'Certo' : 'Errado';
    if (await p.locator('.pilula', { hasText: 'de volta' }).count()) voltou = true;
    await p.locator('.opcao-resposta', { hasText: alvo }).click();
    if (primeira) await foto(p, 'pc-treino-pergunta', false);
    await p.getByRole('button', { name: primeira ? 'Certeza' : 'Dúvida' }).click();
    await p.locator('.resultado').waitFor();
    if (errar) {
      afirmar(await p.getByRole('button', { name: 'Próxima' }).isDisabled(), 'depois de errar, o app pede o motivo antes de seguir');
      await p.getByRole('button', { name: 'Confundi' }).click();
      await p.getByRole('button', { name: 'Pedir explicação à IA' }).click();
      await p.locator('.pilula', { hasText: 'explicação por IA' }).waitFor();
      await foto(p, 'pc-treino-resposta', false);
    }
    primeira = false;
    const botao = p.locator('.cartao .botao.grande.primario');
    await botao.click();
    await p.waitForTimeout(120);
  }
  afirmar(voltou, 'a questão errada voltou na mesma sessão');
  await p.getByRole('heading', { name: 'Resultado do treino' }).waitFor();
  const fim = await p.evaluate(() => {
    const st = window.__app.store;
    const tent = st.tentativas();
    const errada = st.questoes().find((q) => q.resumo.erros === 1);
    return { total: tent.length, primeiras: tent.filter((t) => !t.repeticao).length, motivo: tent.find((t) => !t.acertou)?.motivo, treino: st.treino(), venceEm: errada?.venceEm, explicacaoIA: errada?.explicacaoPorIA, sessoes: st.sessoes().filter((s) => s.origem === 'treino').length, semCartao: st.questoes().filter((q) => q.resumo.acertos === 1 && q.resumo.erros === 0 && !q.cartao).length };
  });
  afirmar(fim.total === 11 && fim.primeiras === 10 && fim.motivo === 'confundi', `tentativas gravadas: ${fim.total} (10 primeiras + 1 repetição), com o motivo do erro`);
  afirmar(fim.treino === null && fim.sessoes === 1, 'treino encerrado e tempo registrado como sessão de questões');
  afirmar(Boolean(fim.venceEm) && fim.explicacaoIA === true, 'questão errada ganhou cartão e a explicação ficou com o selo de IA');
  await foto(p, 'pc-treino-resultado');
  await ir(p, 'estatisticas');
  await p.getByRole('heading', { name: 'Acerto em questões' }).scrollIntoViewIfNeeded();
  afirmar(await p.getByText('90%').count() >= 1, 'estatística de acerto das provas reais: 90% em 10 questões');
  await p.getByRole('button', { name: /^IA \(0\)/ }).click();
  afirmar(await p.getByText('Sem tentativas neste período').count() === 1, 'origem IA aparece separada e vazia');
  await p.getByRole('button', { name: /^Prova real/ }).click();
  await p.locator('#vista').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await foto(p, 'pc-estatisticas-acerto', false);
  afirmar(!(await p.evaluate(() => [...document.querySelectorAll('.rolagem')].some((r) => r.scrollWidth > r.clientWidth + 1))), 'tabelas de acerto cabem sem corte no computador');
  await p.setViewportSize({ width: 390, height: 780 });
  await ir(p, 'questoes');
  afirmar(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'celular questões: sem rolagem lateral');
  await foto(p, 'cel-questoes-resultado');
  await p.setViewportSize({ width: 1280, height: 900 });
  await ir(p, 'hoje');
  afirmar(await p.getByText('Questões para refazer').count() === 0, 'questão errada hoje só volta ao plano quando o cartão vencer');
  afirmar((await p.evaluate(() => window.__CHAMADAS_IA__)) === 3, 'a IA só foi chamada nos três cliques (separar, temas, explicação)');
  await p.context().close();
}

// 7. Fase 3: biblioteca (envio em lote, duplicado, recusas), leitura, temas, geração com validação, rascunhos, contestar, autoexplicação.
{
  const p = await abrir({ largura: 1280, altura: 900, tema: 'light', dados: dadosT });
  await ir(p, 'biblioteca');
  afirmar(await p.getByText('Nenhum material enviado').count() === 1, 'biblioteca vazia mostra estado vazio');
  // Material fictício de teste.
  const md = Buffer.from('# Substâncias de teste\nNo exemplo fictício deste teste, a substância azul evapora a quarenta graus e a substância verde só evapora a noventa graus, como se lê aqui.\n\n## Armazenamento\nA substância azul é guardada em frasco fechado e a substância verde é guardada em frasco aberto, segundo este material de teste.\n\n## Transporte\nAs duas substâncias de teste são transportadas em caixas separadas e identificadas por cor, de acordo com este exemplo.');
  const arquivos = [
    { name: 'material-de-teste.md', mimeType: 'text/markdown', buffer: md },
    { name: 'copia-do-mesmo.md', mimeType: 'text/markdown', buffer: md },
    { name: 'planilha.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('x') },
    { name: 'grande-demais.txt', mimeType: 'text/plain', buffer: Buffer.alloc(33 * 1024 * 1024, 97) },
  ];
  const pdf = process.env.PDF_DE_TESTE;
  if (pdf && existsSync(pdf)) arquivos.push({ name: 'edital-2014.pdf', mimeType: 'application/pdf', buffer: readFileSync(pdf) });
  await p.locator('#bib-arquivos').setInputFiles(arquivos);
  await p.waitForFunction(() => !document.querySelector('.pilula')?.closest('section')?.textContent.includes('na fila') && !/Enviando/.test(document.body.textContent) && document.querySelectorAll('.cartao .lista .pilula').length >= 4, null, { timeout: 90000 });
  const estados = await p.evaluate(() => [...document.querySelectorAll('section.cartao')].find((x) => x.textContent.includes('Envios')).textContent);
  afirmar(/pronto/.test(estados) && /duplicado/.test(estados), 'envio em lote: material aceito e cópia detectada pelo hash');
  afirmar(/limite é 32 MB\. Divida por capítulo/.test(estados) && /Formato não aceito/.test(estados), 'arquivo acima de 32 MB e formato errado recusados com explicação');
  const nMateriais = await p.evaluate(() => window.__app.store.materiais().length);
  afirmar(nMateriais === (arquivos.length === 5 ? 2 : 1), `biblioteca com ${nMateriais} material(is); PDF ${arquivos.length === 5 ? 'lido por página' : 'não testado'}`);
  await foto(p, 'pc-biblioteca');

  // Busca no texto e leitura
  await p.locator('#bib-consulta').fill('frasco fechado');
  await p.getByRole('button', { name: 'Buscar no texto' }).click();
  await p.locator('.resultado-busca').first().waitFor();
  afirmar(/Armazenamento/.test(await p.locator('.resultado-busca').first().textContent()), 'busca no texto encontra o trecho certo');
  await p.locator('.resultado-busca').first().click();
  await p.locator('.leitor').waitFor();
  afirmar(await p.locator('.lista-trechos li').count() === 3, 'leitor: Markdown dividido em 3 trechos pelos títulos');
  await p.getByRole('button', { name: /Sugerir temas com a IA/ }).click();
  await p.getByRole('button', { name: /Confirmar as 3 sugestões/ }).waitFor();
  afirmar(await p.evaluate(() => Object.keys(window.__app.store.materiais().find((m) => m.formato === 'md').temasPorTrecho).length) === 0, 'temas sugeridos pela IA ficam pendentes até a confirmação');
  await p.getByRole('button', { name: /Confirmar as 3 sugestões/ }).click();
  await p.locator('dialog .primario').click();
  await p.waitForFunction(() => Object.keys(window.__app.store.materiais().find((m) => m.formato === 'md').temasPorTrecho).length === 3);
  await p.locator('.lista-trechos input').nth(0).check();
  await foto(p, 'pc-leitor', false);
  await p.getByRole('link', { name: /Gerar questões \(1 trecho\)/ }).click();

  // Geração: 4 vêm da IA simulada; 1 tem citação inexistente e é descartada; 1 diverge na verificação.
  await p.getByRole('button', { name: 'Gerar questões' }).click();
  await p.getByRole('heading', { name: 'Última geração' }).waitFor();
  const relatorio = await p.locator('section.cartao', { hasText: 'Última geração' }).textContent();
  afirmar(/3 questões salvas como rascunho em 2 pedidos/.test(relatorio) && /1 \(a citação não existe no trecho\)/.test(relatorio), 'geração: 3 salvas, 1 descartada por citação inexistente, 2 pedidos');
  afirmar(/1 marcada como suspeita/.test(relatorio), 'a segunda chamada divergiu em 1 e ela ficou suspeita');
  const geradas = await p.evaluate(() => window.__app.store.questoes().filter((q) => q.origem === 'ia').map((q) => ({ s: q.situacao, b: q.banca, c: q.trechosFonte[0].citacao, t: q.temas.length, p: q.pistas })));
  afirmar(geradas.every((q) => ['rascunho', 'suspeita'].includes(q.s) && q.b === '' && q.c && q.t === 1), 'toda questão de IA nasce rascunho, sem banca, com citação e com o tema do trecho');
  afirmar(geradas.some((q) => q.p.some((x) => x.includes('sempre'))), 'pista ("sempre") detectada por código');
  await foto(p, 'pc-gerar');
  await p.getByRole('button', { name: 'Revisar os rascunhos' }).click();
  await p.getByText('Rascunho 1 de 3').waitFor();
  await p.locator('mark').waitFor();
  await foto(p, 'pc-rascunho');
  await p.keyboard.press('a');
  await p.getByText('Rascunho 1 de 2').waitFor();
  afirmar(true, 'atalho A aprova o rascunho');
  afirmar(await p.getByText(/Suspeita: na segunda leitura/).count() === 1, 'rascunho suspeito explica a divergência');
  await p.getByRole('button', { name: 'Contestar' }).click();
  await p.locator('dialog .resultado strong', { hasText: 'O material não resolve a questão' }).waitFor();
  afirmar(true, 'contestar: a IA pode admitir que o material não resolve');
  await p.locator('dialog .dlg-pe .botao', { hasText: 'Fechar' }).click();
  await p.locator('dialog').waitFor({ state: 'detached' });
  await p.getByText(/Reavaliação anterior/).waitFor();
  await p.keyboard.press('d');
  await p.getByText('Rascunho 1 de 1').waitFor();
  await p.getByRole('button', { name: 'Aprovar' }).click();
  await p.getByText('Nenhum rascunho para revisar').waitFor();
  const aprovadas = await p.evaluate(() => window.__app.store.questoes().filter((q) => q.origem === 'ia').map((q) => q.situacao));
  afirmar(aprovadas.length === 2 && aprovadas.every((x) => x === 'aprovada'), 'duas aprovadas, a suspeita descartada; nada entra no treino sem aprovação');

  // Autoexplicação e par "confundo"
  const temaId = await p.evaluate(() => Object.values(window.__app.store.materiais().find((m) => m.formato === 'md').temasPorTrecho)[0][0]);
  await p.evaluate((id) => { window.__app.autoexplicar(id); }, temaId);
  await p.locator('#autoexplicacao').fill('A substância azul evapora antes da verde. Não lembro como cada uma é guardada nem transportada.');
  await p.getByRole('button', { name: /Comparar com o material/ }).click();
  await p.getByText('Lacunas (2)').waitFor();
  afirmar(await p.locator('dialog .pilula', { hasText: 'citação não encontrada no material' }).count() === 1, 'autoexplicação: lacuna com citação inventada vem marcada');
  await foto(p, 'pc-autoexplicacao', false);
  await p.getByRole('button', { name: 'Guardar no tema' }).click();
  await p.waitForFunction((id) => (window.__app.store.temas().find((t) => t.id === id).explicacoes || []).length === 1, temaId);
  await p.evaluate(async (id) => { const st = window.__app.store; const outro = st.temas().find((t) => t.id !== id && t.disciplinaId === st.temas().find((x) => x.id === id).disciplinaId && !st.temas().some((x) => x.paiId === t.id)); await st.salvarConfusoes([{ a: id, b: outro.id, criadoEm: new Date().toISOString() }]); }, temaId);
  await ir(p, 'questoes');
  await p.getByRole('button', { name: 'Gerar com IA' }).click();
  afirmar(await p.locator('#ger-par').count() === 1, 'par "confundo" aparece como opção de geração');
  const chamadas = await p.evaluate(() => window.__CHAMADAS_IA__);
  afirmar(chamadas === 5, `a IA foi chamada 5 vezes, todas por clique (temas, gerar, verificar, contestar, autoexplicação): ${chamadas}`);
  const backup = await p.evaluate(async () => { const { exportarBackup } = await import('./js/data/repositorio.js'); const b = await exportarBackup(window.__app.store.adaptador); return { materiais: Object.keys(b.colecoes.materiais || {}).length, arquivos: b.arquivos.length, confusoes: b.colecoes.config.confusoes.pares.length }; });
  afirmar(backup.materiais === nMateriais && backup.arquivos === nMateriais * 2 && backup.confusoes === 1, 'backup leva materiais, lista de arquivos e pares "confundo"');
  await p.setViewportSize({ width: 390, height: 780 });
  await ir(p, 'biblioteca');
  await p.locator('.leitor').waitFor(); // o leitor continua aberto no material em que estava
  afirmar(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), 'celular leitor: sem rolagem lateral');
  await foto(p, 'cel-leitor');
  await p.context().close();
}

await navegador.close();
servidor.close();
if (erros.length) { console.log('\nProblemas:\n' + erros.join('\n')); process.exit(1); }
console.log('\nFumaça: tudo certo. Capturas em ' + saida);
