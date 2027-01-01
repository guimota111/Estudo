# Estudos PCDF

App pessoal de estudos para o concurso de Perito Médico-Legista da PCDF. É um artefato privado do Claude:
a página fica em `app/`, sem etapa de build, e usa as capacidades `db` (dados), `downloads` (backup e CSV),
`sample` (IA, só por clique) e `assets` (texto original das provas importadas).

## Estrutura

- `app/index.html`, `app/css/app.css`: página e estilos (tema claro e escuro).
- `app/js/core/`: motor em funções puras, sem acesso a rede nem a relógio: fuso (`tempo.js`), teto de intervalo
  (`espacamento.js`), FSRS (`fsrs.js`), estados dos temas (`estados.js`), prioridade e plano do dia (`prioridade.js`,
  `plano.js`), pontuação (`pontuacao.js`), sessões e cronômetro (`sessao.js`), estatísticas (`stats.js`),
  backup e migrações (`backup.js`, `migracoes.js`); na Fase 2, questões (`questoes.js`), treino (`treino.js`),
  importação de provas (`importacao.js`) e estatísticas de acerto (`acerto.js`); na Fase 3, biblioteca
  (`biblioteca.js`) e geração por IA, contestação e autoexplicação (`geracao.js`); na Fase 4, simulado (`simulado.js`),
  discursiva (`discursiva.js`) e troca de edital (`troca.js`).
- `app/js/data/`: adaptadores de armazenamento (banco do artefato ou memória) e o estado do app.
- `app/js/ui/`: telas. Todo texto entra na página como texto, nunca como HTML.
- `app/js/vendor/`: cópias de `ts-fsrs` 5.4.2 e de `pdf.js` 4.10.38, com o worker (`npm run vendor`).
- `seed/edital-2014.json` e `.md`: árvore do Edital nº 01/2014, gerada por `npm run seed`. Só entra no banco depois de aprovada.
- `tests/`: testes do motor. `scripts/fumaca.mjs`: teste da interface em navegador, com dados em memória.

## Dados

Um documento por item. Coleções: `config` (`app`, `meta`, `cronometro`, `treino`), `editais`, `disciplinas`, `temas`, `agenda`
e três famílias de subcoleções, para nenhuma coleção crescer sem limite:
`sessoes/<AAAA-MM>/itens` (uma sessão por documento), `tentativas/<AAAA-MM>/dias` (um documento por dia, com as
tentativas do dia) e `cadernos/<id>/questoes` (uma questão por documento; cada prova importada é um caderno).
A questão guarda também o próprio cartão FSRS e o resumo das tentativas.
`materiais` tem um documento por arquivo da biblioteca (metadados e temas por trecho); o arquivo original e o texto
extraído, já dividido em trechos, ficam em `assets`. `config/confusoes` guarda os pares de temas marcados como "confundo".
`simulados` e `discursivas` guardam um documento por prova feita; a prova em andamento fica em `config/simulado` e
`config/discursiva`. Na troca de edital nada é apagado: os temas antigos ficam arquivados com `substituidoPor`, e o
app resolve o id antigo para o tema novo ao ler sessões e tentativas antigas.
Cada tema guarda estado, histórico, recuperações e o cartão FSRS. Nada é gravado ao carregar a página.
Mudança de esquema: aumentar `ESQUEMA` em `core/config.js` e acrescentar a migração em `core/migracoes.js`;
o app pede backup e um clique antes de migrar.

## Comandos

```bash
npm install
```

```bash
npm test
```

```bash
npm run fumaca
```

Dias e semanas seguem o fuso America/Sao_Paulo. Os números marcados como heurística ficam em Configurações.
