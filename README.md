# Estudos PCDF

App pessoal de estudos para o concurso de Perito Médico-Legista da PCDF. É um artefato privado do Claude:
a página fica em `app/`, sem etapa de build, e usa as capacidades `db` (dados), `downloads` (backup e CSV)
e, nas próximas fases, `assets` e `sample`.

## Estrutura

- `app/index.html`, `app/css/app.css`: página e estilos (tema claro e escuro).
- `app/js/core/`: motor em funções puras, sem acesso a rede nem a relógio: fuso (`tempo.js`), teto de intervalo
  (`espacamento.js`), FSRS (`fsrs.js`), estados dos temas (`estados.js`), prioridade e plano do dia (`prioridade.js`,
  `plano.js`), pontuação (`pontuacao.js`), sessões e cronômetro (`sessao.js`), estatísticas (`stats.js`),
  backup e migrações (`backup.js`, `migracoes.js`).
- `app/js/data/`: adaptadores de armazenamento (banco do artefato ou memória) e o estado do app.
- `app/js/ui/`: telas. Todo texto entra na página como texto, nunca como HTML.
- `app/js/vendor/ts-fsrs.js`: cópia da biblioteca `ts-fsrs` 5.4.2 (`npm run vendor`).
- `seed/edital-2014.json` e `.md`: árvore do Edital nº 01/2014, gerada por `npm run seed`. Só entra no banco depois de aprovada.
- `tests/`: testes do motor. `scripts/fumaca.mjs`: teste da interface em navegador, com dados em memória.

## Dados

Um documento por item. Coleções: `config` (`app`, `meta`, `cronometro`), `editais`, `disciplinas`, `temas`, `agenda`
e as sessões em `sessoes/<AAAA-MM>/itens` (uma coleção por mês; `sessoes/<AAAA-MM>` é o índice dos meses).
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
