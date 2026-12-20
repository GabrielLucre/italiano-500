# Italiano 500

Tutor de italiano pelo método das 500 palavras ativas. O progresso fica num banco SQLite
(`data/italiano.db`), então o tutor não depende do contexto do chat.

## Rodar

```bash
cd ~/Documents/italiano-500
npm start            # http://localhost:5050
```

Requisitos: Node 22.5+ (usa o SQLite nativo, sem `npm install`) e o Claude Code instalado
e logado (`claude`). O chat da aula chama `claude -p` em modo headless, então usa a sua
assinatura e não precisa de chave de API.

A configuração fica em `.env` (modelo em `.env.example`): `TUTOR_PROVIDER`, `TUTOR_MODEL`
(ex.: `sonnet`), `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `OPENROUTER_PROVIDERS`, além de `PORT` e `ITALIANO_DB`.

## Tutor: Claude ou OpenRouter

Para trocar, use **Ajustes → Tutor**. Vale na hora, sem reiniciar.

- **Claude** (padrão): uma sessão do Claude Code por aula. A 1ª mensagem cria a sessão com o estado completo do banco.
  As seguintes usam `--resume` e mandam só a mensagem nova e um estado curto, então o histórico vem do cache.
  Se a sessão sumir, ela é recriada a partir do banco. As sessões ficam em `data/sessions/`.
  Para voltar ao modo antigo (uma chamada isolada por mensagem): `TUTOR_SESSION=off`.
- **OpenRouter**: troque `CHAVE_AQUI` em `OPENROUTER_API_KEY` no `.env` e reinicie.
  Os provedores seguem a ordem fixa de `OPENROUTER_PROVIDERS`, sem fallback, com `data_collection: deny` e sem raciocínio.

Passe o mouse no chip 📊 de cada resposta para ver tokens e custo. O resumo de cada aula, no Painel, mostra o total.
Se o modelo não mandar o bloco de registro, aparece **⚠ não gravou no banco** naquela resposta.

## Telas

- **Aula**: chat com o tutor. Cada resposta mostra as palavras novas, os flashcards criados e o contador.
  Selecione qualquer palavra para 🔊 ouvir, 🐢 ouvir devagar, abrir no Forvo, Google Tradutor,
  WordReference ou Reverso, ou criar um flashcard. 🎤 dita em italiano (Chrome/Edge).
  **🎧 Treinar no ChatGPT voz** copia um roteiro com o seu vocabulário e abre o ChatGPT. Depois é só tocar no ícone de voz.
- **Painel**: progresso até 500, palavras novas por dia, sequência de dias, caixas, histórico das aulas.
- **Vocabulário**: busca, filtros, edição, e áudio e links externos para cada palavra.
- **Flashcards**: sistema de caixas (Leitner): caixa 1 todo dia, 2 a cada 2 dias, 3 a cada 4, 4 a cada 8, 5 aprendida.
  Responda digitando ou falando, ouça a palavra e grave a sua voz para comparar. Atalhos: espaço vira o cartão, 1 = errei, 2 = acertei.
- **Ajustes**: regras do tutor (auto-melhora), voz e velocidade, e importação de um bloco `SALVAR` antigo.

## Usar no terminal com o Claude Code

`SKILL.md` é a versão da skill que lê e grava no mesmo banco pelo `cli.js`
(`node cli.js` sem argumentos lista os comandos). Para instalar:
`ln -s ~/Documents/italiano-500 ~/.claude/skills/italiano-500`.
A skill antiga, com o bloco SALVAR, está em `SKILL.sem-banco.md`.

## Backup

Basta copiar `data/italiano.db`.
