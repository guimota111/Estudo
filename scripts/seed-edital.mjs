// Gera seed/edital-2014.json e seed/edital-2014.md a partir do Anexo I do Edital nº 01/2014
// (PCDF, Perito Médico-Legista, Fundação Universa). O JSON só entra no banco depois da aprovação do usuário.
// Convenção: tema = item numerado do edital; subtema = subitem numerado ou, onde o edital lista
// termos em sequência (Medicina Legal e alguns outros), cada termo ou grupo de termos.
import { writeFileSync } from 'node:fs';
import { documentosDoEdital } from '../app/js/core/edital.js';

const LEI = 'Legislação: conferir a redação vigente em fonte oficial.';
const VOCE = (t) => `Indicado por você: ${t}. Confirmar em fonte oficial antes de usar.`;
// [código, título, subtemas?, conferir?]; subtema: 'título' (sem número no edital) ou [código, título, conferir?]
const DISCIPLINAS = [
  ['lp', 'Língua Portuguesa', 'gerais', null, [
    ['1', 'Compreensão e interpretação de textos de gêneros variados'],
    ['2', 'Reconhecimento de tipos e gêneros textuais'],
    ['3', 'Domínio da ortografia oficial', [['3.1', 'Emprego das letras'], ['3.2', 'Emprego da acentuação gráfica']]],
    ['4', 'Domínio dos mecanismos de coesão textual', [
      ['4.1', 'Emprego de elementos de referenciação, substituição e repetição, de conectores e outros elementos de sequenciação textual'],
      ['4.2', 'Emprego/correlação de tempos e modos verbais']]],
    ['5', 'Domínio da estrutura morfossintática do período', [
      ['5.1', 'Relações de coordenação entre orações e entre termos da oração'],
      ['5.2', 'Relações de subordinação entre orações e entre termos da oração'],
      ['5.3', 'Emprego dos sinais de pontuação'],
      ['5.4', 'Concordância verbal e nominal'],
      ['5.5', 'Emprego do sinal indicativo de crase'],
      ['5.6', 'Colocação dos pronomes átonos']]],
    ['6', 'Reescritura de frases e parágrafos do texto', [
      ['6.1', 'Substituição de palavras ou de trechos de texto'],
      ['6.2', 'Retextualização de diferentes gêneros e níveis de formalidade']]],
    ['7', 'Correspondência oficial (conforme Manual de Redação da Presidência da República)', [
      ['7.1', 'Adequação da linguagem ao tipo de documento'],
      ['7.2', 'Adequação do formato do texto ao gênero']],
    'O edital cita o Manual de Redação da Presidência da República: conferir a edição vigente.'],
  ]],
  ['atu', 'Atualidades', 'gerais', null, [
    ['1', 'Tópicos atuais e relevantes de diversas áreas (desenvolvimento sustentável, ecologia, tecnologia, energia, política, economia, sociedade, relações internacionais, educação, saúde, segurança, artes e literatura) e suas vinculações históricas'],
    ['2', 'Atualidades e contextos históricos, geográficos, sociais, políticos, econômicos e culturais do Distrito Federal e da Região Integrada de Desenvolvimento do Entorno (RIDE)'],
    ['3', 'Noções de cidadania'],
  ]],
  ['inf', 'Noções de Informática', 'gerais', 'O edital de 2014 cita versões antigas (Windows 7, Office 2010, BrOffice, Internet Explorer, Outlook Express). Conferir no edital novo.', [
    ['1', 'Noções de sistema operacional (ambientes Linux e Windows 7)', ['Ambiente Linux', 'Ambiente Windows 7']],
    ['2', 'Edição de textos, planilhas e apresentações (ambientes Microsoft Office 2010 e BrOffice)', ['Edição de textos', 'Planilhas', 'Apresentações']],
    ['3', 'Redes de computadores', [
      ['3.1', 'Conceitos básicos, ferramentas, aplicativos e procedimentos de Internet e intranet'],
      ['3.2', 'Programas de navegação (Microsoft Internet Explorer, Mozilla Firefox, Google Chrome e similares)'],
      ['3.3', 'Programas de correio eletrônico (Outlook Express, Mozilla Thunderbird e similares)'],
      ['3.4', 'Sítios de busca e pesquisa na Internet'],
      ['3.5', 'Grupos de discussão'],
      ['3.6', 'Redes sociais'],
      ['3.7', 'Computação na nuvem (cloud computing)']]],
    ['4', 'Conceitos de organização e de gerenciamento de informações, arquivos, pastas e programas'],
    ['5', 'Segurança da informação', [
      ['5.1', 'Procedimentos de segurança'],
      ['5.2', 'Noções de vírus, worms e pragas virtuais'],
      ['5.3', 'Aplicativos para segurança (antivírus, firewall, anti-spyware etc.)'],
      ['5.4', 'Procedimentos de backup'],
      ['5.5', 'Armazenamento de dados na nuvem (cloud storage)']]],
  ]],
  ['rl', 'Raciocínio Lógico', 'gerais', null, [
    ['1', 'Estruturas lógicas'],
    ['2', 'Lógica de argumentação: analogias, inferências, deduções e conclusões'],
    ['3', 'Lógica sentencial (ou proposicional)', [
      ['3.1', 'Proposições simples e compostas'], ['3.2', 'Tabelas-verdade'], ['3.3', 'Equivalências'], ['3.4', 'Leis de De Morgan'], ['3.5', 'Diagramas lógicos']]],
    ['4', 'Lógica de primeira ordem'],
    ['5', 'Princípios de contagem e probabilidade', ['Princípios de contagem', 'Probabilidade']],
    ['6', 'Operações com conjuntos'],
    ['7', 'Raciocínio lógico envolvendo problemas aritméticos, geométricos e matriciais', ['Problemas aritméticos', 'Problemas geométricos', 'Problemas matriciais']],
  ]],
  ['leg', 'Legislação aplicável à PCDF', 'gerais', LEI, [
    ['1', 'Lei nº 9.264/1996 (desmembramento e reorganização da Carreira Policial Civil do Distrito Federal)'],
    ['2', 'Decreto nº 59.310/1966 (Regime Jurídico dos Funcionários Policiais Civis do Departamento Federal de Segurança Pública e da Polícia do Distrito Federal)'],
    ['3', 'Lei nº 4.878/1965 (regime jurídico peculiar dos funcionários policiais civis da União e do Distrito Federal)'],
    ['4', 'Lei Distrital nº 837, de 28 de dezembro de 1994'],
    ['5', 'Lei nº 8.112, de 11 de dezembro de 1990'],
    ['6', 'Lei nº 12.030, de 17 de setembro de 2009'],
    ['7', 'Regimento Interno da PCDF (Decreto Distrital nº 30.490, de 22 de junho de 2009)'],
  ]],
  ['con', 'Noções de Direito Constitucional', 'gerais', LEI, [
    ['1', 'Constituição da República Federativa do Brasil de 1988', [['1.1', 'Princípios fundamentais']]],
    ['2', 'Aplicabilidade das normas constitucionais', [['2.1', 'Normas de eficácia plena, contida e limitada'], ['2.2', 'Normas programáticas']]],
    ['3', 'Direitos e garantias fundamentais', ['Direitos e deveres individuais e coletivos', 'Direitos sociais', 'Direitos de nacionalidade', 'Direitos políticos', 'Partidos políticos']],
    ['4', 'Organização político-administrativa do Estado', [['4.1', 'Estado federal brasileiro, União, estados, Distrito Federal, municípios e territórios']]],
    ['5', 'Administração pública', ['Disposições gerais', 'Servidores públicos']],
    ['6', 'Poder Executivo', [['6.1', 'Atribuições e responsabilidades do presidente da República']]],
    ['7', 'Poder Legislativo', [['7.1', 'Estrutura'], ['7.2', 'Funcionamento e atribuições'], ['7.3', 'Processo legislativo']]],
    ['8', 'Poder Judiciário', [['8.1', 'Disposições gerais'], ['8.2', 'Órgãos do Poder Judiciário']]],
    ['9', 'Funções essenciais à Justiça'],
    ['10', 'Defesa do Estado e das instituições democráticas', [['10.1', 'Segurança pública'], ['10.2', 'Organização da segurança pública']]],
    ['11', 'Ordem social', [['11.1', 'Base e objetivos da ordem social'], ['11.2', 'Seguridade social'], ['11.3', 'Meio ambiente'], ['11.4', 'Família, criança, adolescente, idoso e índio']]],
    ['12', 'Lei Orgânica do Distrito Federal', [
      ['12.1', 'Dos Fundamentos da Organização dos Poderes e do Distrito Federal'], ['12.2', 'Da Organização do Distrito Federal'], ['12.3', 'Da Organização dos Poderes'],
      ['12.4', 'Da Ordem Social e do Meio Ambiente'], ['12.5', 'Da Segurança Pública'], ['12.6', 'Da Polícia Civil']]],
  ]],
  ['adm', 'Noções de Direito Administrativo', 'gerais', LEI, [
    ['1', 'Estado, Governo e Administração Pública', [['1.1', 'Conceitos, elementos, poderes e organização'], ['1.2', 'Natureza, fins e princípios']]],
    ['2', 'Organização administrativa da União: administração direta e indireta'],
    ['3', 'Atos administrativos', [
      ['3.1', 'Conceitos, requisitos, elementos, pressupostos e classificação'], ['3.2', 'Fato e ato administrativo'], ['3.3', 'Atos administrativos em espécie'],
      ['3.4', 'O silêncio no direito administrativo'], ['3.5', 'Cassação'], ['3.6', 'Revogação e anulação'], ['3.7', 'Processo administrativo'],
      ['3.8', 'Fatos da administração pública: atos da administração pública e fatos administrativos'],
      ['3.9', 'Formação do ato administrativo: elementos, procedimento administrativo'],
      ['3.10', 'Validade, eficácia e autoexecutoriedade do ato administrativo'],
      ['3.11', 'Atos administrativos simples, complexos e compostos'], ['3.12', 'Atos administrativos unilaterais, bilaterais e multilaterais'],
      ['3.13', 'Atos administrativos gerais e individuais'], ['3.14', 'Atos administrativos vinculados e discricionários'],
      ['3.15', 'Mérito do ato administrativo, discricionariedade'], ['3.16', 'Ato administrativo inexistente'],
      ['3.17', 'Teoria das nulidades no direito administrativo'], ['3.18', 'Atos administrativos nulos e anuláveis'], ['3.19', 'Vícios do ato administrativo'],
      ['3.20', 'Teoria dos motivos determinantes'], ['3.21', 'Revogação, anulação e convalidação do ato administrativo']]],
    ['4', 'Lei nº 8.429/1992 (sanções aplicáveis aos agentes públicos nos casos de enriquecimento ilícito; improbidade administrativa)', null, VOCE('reforma da improbidade (Lei 14.230/2021)')],
    ['5', 'Poderes administrativos', [['5.1', 'Poder hierárquico'], ['5.2', 'Poder disciplinar'], ['5.3', 'Poder regulamentar'], ['5.4', 'Poder de polícia'], ['5.5', 'Uso e abuso do poder']]],
    ['6', 'Controle e responsabilização da administração', [['6.1', 'Controle administrativo'], ['6.2', 'Controle judicial'], ['6.3', 'Controle legislativo'], ['6.4', 'Responsabilidade civil do Estado']]],
  ]],
  ['ml', 'Medicina Legal', 'especificos', null, [
    ['1', 'Antropologia forense', ['Identidade', 'Identificação', 'Identidades médico-legal e judiciária']],
    ['2', 'Sexologia forense', ['Himeneologia', 'Diagnóstico da gravidez, parto e puerpério', 'Exclusão médico-legal da paternidade', 'Infanticídio', 'Sexualidade anômala e criminosa']],
    ['3', 'Traumatologia forense', [
      'Lesões por instrumentos contundentes', 'Lesões por instrumentos cortantes', 'Lesões por instrumentos perfurantes', 'Lesões por instrumentos perfurocortantes',
      'Lesões por projéteis de arma de fogo', 'Lesões por explosões', 'Lesões pela ação do calor', 'Lesões pela ação do frio',
      'Lesões pela ação da radiação', 'Lesões pela ação da eletricidade', 'Lesões pela ação da pressão atmosférica']],
    ['4', 'Asfixiologia forense', ['Enforcamento', 'Estrangulamento', 'Esganadura', 'Sufocação', 'Afogamento']],
    ['5', 'Toxicologia forense', [
      'Alimento, medicamento e veneno; espécies de veneno', 'Vias de penetração e defesa orgânica', 'Fatores que influenciam e modo de ação dos venenos',
      'Eliminação, sintomas e socorro', 'Necropsia e perícia toxicológica']],
    ['6', 'Tanatologia forense', [
      'A vida e a morte', 'Mortes anatômica, histológica, aparente, relativa, intermediária e real', 'Sinais de morte real e diagnóstico da morte',
      'Inumação, exumação, cremação e embalsamamento', 'Determinação da data da morte', 'Putrefação e transformações especiais do cadáver',
      'Lesões intra vitam e post mortem', 'Mortes súbita e agônica; sobrevida']],
    ['7', 'Necropsia, inspeções interna e externa do cadáver', ['Inspeção externa do cadáver', 'Inspeção interna do cadáver']],
    ['8', 'Causas jurídicas da morte', ['Suicídio', 'Homicídio', 'Morte acidental', 'Diagnóstico comparado']],
  ]],
  ['pen', 'Noções de Direito Penal', 'especificos', LEI, [
    ['1', 'Aplicação da lei penal', [
      ['1.1', 'Princípios da legalidade e da anterioridade'], ['1.2', 'Lei penal no tempo e no espaço'], ['1.3', 'Tempo e lugar do crime'],
      ['1.4', 'Lei penal excepcional, especial e temporária'], ['1.5', 'Territorialidade e extraterritorialidade da lei penal'], ['1.6', 'Contagem de prazo'],
      ['1.7', 'Interpretação da lei penal'], ['1.8', 'Analogia'], ['1.9', 'Irretroatividade da lei penal']]],
    ['2', 'Infração penal: elementos, espécies, sujeito ativo e sujeito passivo'],
    ['3', 'O fato típico e seus elementos', [
      ['3.1', 'Crime consumado e tentado'], ['3.2', 'Concurso de crimes'], ['3.3', 'Ilicitude e causas de exclusão'], ['3.4', 'Punibilidade'],
      ['3.5', 'Excesso punível'], ['3.6', 'Culpabilidade (elementos e causas de exclusão)']]],
    ['4', 'Imputabilidade penal'],
    ['5', 'Concurso de pessoas'],
    ['6', 'Crimes contra a pessoa'],
    ['7', 'Crimes contra o patrimônio'],
    ['8', 'Crimes contra a dignidade sexual'],
    ['9', 'Crimes contra a fé pública'],
    ['10', 'Crimes contra a administração pública'],
    ['11', 'Lei nº 11.343/2006 (tráfico ilícito e uso indevido de substâncias entorpecentes)'],
    ['12', 'Lei nº 12.850/2013 (crime organizado)'],
    ['13', 'Lei nº 8.072/1990 (crimes hediondos)'],
    ['14', 'Lei nº 7.716/1989 (crimes resultantes de preconceitos de raça ou de cor)'],
    ['15', 'Lei nº 9.455/1997 (crimes de tortura)'],
    ['16', 'Lei nº 9.605/1998 (crimes contra o meio ambiente)'],
    ['17', 'Lei nº 10.826/2003 (Estatuto do Desarmamento)'],
    ['18', 'Lei nº 8.069/1990 (Estatuto da Criança e do Adolescente)'],
    ['19', 'Lei nº 9.503/1997 (crimes de trânsito, Código de Trânsito Brasileiro)'],
    ['20', 'Lei nº 11.340/2006 (violência doméstica e familiar contra a mulher, Lei Maria da Penha)'],
    ['21', 'Decreto-Lei nº 3.688/1941 (Lei das Contravenções Penais)'],
    ['22', 'Lei nº 4.898/1965 (abuso de autoridade)', null, VOCE('nova lei de abuso de autoridade (Lei 13.869/2019)')],
    ['23', 'Disposições constitucionais aplicáveis ao Direito Penal'],
  ]],
  ['pp', 'Noções de Direito Processual Penal', 'especificos', LEI, [
    ['1', 'Inquérito policial', [
      ['1.1', 'Histórico, natureza, conceito, finalidade, características, fundamento, titularidade, grau de cognição, valor probatório, formas de instauração, notitia criminis, delatio criminis, procedimentos investigativos, indiciamento, garantias do investigado'],
      ['1.2', 'Conclusão, prazos']]],
    ['2', 'Prova', [
      ['2.1', 'Exame do corpo de delito e perícias em geral', VOCE('cadeia de custódia no CPP (Lei 13.964/2019)')],
      ['2.2', 'Interrogatório do acusado'], ['2.3', 'Confissão'], ['2.4', 'Qualificação e oitiva do ofendido'], ['2.5', 'Testemunhas'],
      ['2.6', 'Reconhecimento de pessoas e coisas'], ['2.7', 'Acareação'], ['2.8', 'Documentos de prova'], ['2.9', 'Indícios'], ['2.10', 'Busca e apreensão']]],
    ['3', 'Restrição de liberdade', [
      ['3.1', 'Prisão em flagrante'], ['3.2', 'Prisão preventiva'], ['3.3', 'Lei nº 7.960/1989 (prisão temporária)'], ['3.4', 'Alterações da Lei nº 12.403/2011']]],
    ['4', 'Lei nº 9.296/1996 (interceptação telefônica)'],
    ['5', 'Disposições constitucionais aplicáveis ao Direito Processual Penal'],
  ]],
  ['cri', 'Noções de Criminalística', 'especificos', null, [
    ['1', 'Histórico e doutrina da Criminalística'],
    ['2', 'Postulados da Criminalística'],
    ['3', 'Noções e princípios da Criminalística'],
    ['4', 'Tipos de provas', ['Prova confessional', 'Prova testemunhal', 'Prova documental', 'Prova pericial']],
    ['5', 'Métodos da Criminalística'],
    ['6', 'Corpo de delito: conceito', null, VOCE('cadeia de custódia no CPP (Lei 13.964/2019)')],
    ['7', 'Classificação dos locais de crime', [
      ['7.1', 'Quanto à natureza do fato'], ['7.2', 'Quanto à natureza da área: local de crime interno e local de crime externo'],
      ['7.3', 'Quanto à divisão: local mediato, imediato e relacionado'], ['7.4', 'Quanto à preservação: idôneo e inidôneo'],
      ['7.5', 'Isolamento de local', VOCE('cadeia de custódia no CPP (Lei 13.964/2019)')]]],
    ['8', 'Documentos criminalísticos', ['Auto', 'Laudo pericial', 'Parecer criminalístico']],
    ['9', 'Finalidade da Criminalística: constatação do fato, verificação dos meios e dos modos e possível indicação da autoria'],
  ]],
];

const ID = 'e2014';
const conf = (motivo) => (motivo ? { motivo } : null);
const json = {
  edital: {
    id: ID,
    nome: 'Edital 2014 (provisório)',
    provisorio: true,
    banca: 'Fundação Universa',
    fonte: 'Edital nº 01 – PCDF – Perito Médico-Legista, de 30/12/2014, Anexo I (DODF nº 275, edição extra, 31/12/2014)',
    url: 'https://cientificaconcursos.com.br/wp-content/uploads/2024/12/Edital-PCDF-Medico-Legista-2014-2.pdf',
  },
  disciplinas: DISCIPLINAS.map(([sigla, nome, grupo, conferir, temas]) => ({
    id: `${ID}-${sigla}`, nome, grupo, conferir: conf(conferir),
    temas: temas.map(([codigo, titulo, subtemas, confTema]) => ({
      id: `${ID}-${sigla}-${codigo}`, codigo, titulo, conferir: conf(confTema),
      subtemas: (subtemas || []).map((s, k) => (typeof s === 'string'
        ? { id: `${ID}-${sigla}-${codigo}-${String.fromCharCode(97 + k)}`, codigo: '', titulo: s, conferir: null }
        : { id: `${ID}-${sigla}-${s[0].replace('.', '-')}`, codigo: s[0], titulo: s[1], conferir: conf(s[2]) })),
    })),
  })),
};

const { erros, docs } = documentosDoEdital(json);
if (erros.length) { console.error(erros); process.exit(1); }

let md = `# ${json.edital.nome}\n\nFonte: ${json.edital.fonte}.\n\n`;
const folhas = docs.temas.filter((t) => !docs.temas.some((x) => x.paiId === t.id)).length;
md += `${docs.disciplinas.length} disciplinas, ${docs.temas.filter((t) => !t.paiId).length} temas, ${docs.temas.filter((t) => t.paiId).length} subtemas; ${folhas} unidades de estudo (folhas).\n\n`;
md += 'Marcas: **[conferir]** = conferir atualização. Subtemas sem número são termos que o edital lista em sequência.\n';
for (const grupo of ['gerais', 'especificos']) {
  md += `\n## Conhecimentos ${grupo === 'gerais' ? 'gerais' : 'específicos'}\n`;
  for (const d of json.disciplinas.filter((x) => x.grupo === grupo)) {
    const n = d.temas.reduce((s, t) => s + (t.subtemas.length || 1), 0);
    md += `\n### ${d.nome} (${n} unidades)${d.conferir ? ' **[conferir]**' : ''}\n`;
    if (d.conferir) md += `\n> ${d.conferir.motivo}\n`;
    md += '\n';
    for (const t of d.temas) {
      md += `- **${t.codigo}** ${t.titulo}${t.conferir ? ` **[conferir]** ${t.conferir.motivo}` : ''}\n`;
      for (const s of t.subtemas) md += `  - ${s.codigo ? `${s.codigo} ` : ''}${s.titulo}${s.conferir ? ` **[conferir]** ${s.conferir.motivo}` : ''}\n`;
    }
  }
}
writeFileSync('seed/edital-2014.json', JSON.stringify(json, null, 1) + '\n');
writeFileSync('seed/edital-2014.md', md);
console.log(`${docs.disciplinas.length} disciplinas, ${docs.temas.length} temas e subtemas, ${folhas} folhas`);
for (const d of json.disciplinas) console.log(`  ${d.nome}: ${d.temas.length} temas, ${d.temas.reduce((s, t) => s + t.subtemas.length, 0)} subtemas`);
