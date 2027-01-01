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
  await pagina.addInitScript((d) => { window.__DADOS_DE_TESTE__ = d; }, dados);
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

await navegador.close();
servidor.close();
if (erros.length) { console.log('\nProblemas:\n' + erros.join('\n')); process.exit(1); }
console.log('\nFumaça: tudo certo. Capturas em ' + saida);
