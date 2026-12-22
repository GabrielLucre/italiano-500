# Italiano 500

Tutor de italiano pelo método das 500 palavras ativas. O progresso fica num banco SQLite
(`data/italiano.db`), então o tutor não depende do contexto do chat.

## Rodar

```bash
cd ~/Documents/italiano-500
npm start            # http://localhost:5050
npm run voz          # opcional: já baixa a voz e o ditado (senão, baixa no 1º uso)
npm run celular      # também na rede de casa, com HTTPS e senha
npm test
```

Requisitos: Node 22.5+ (usa o SQLite nativo, sem `npm install`) e o Claude Code instalado
e logado (`claude`). O chat da aula chama `claude -p` em modo headless, então usa a sua
assinatura e não precisa de chave de API.

A configuração fica em `.env` (modelo em `.env.example`): `TUTOR_PROVIDER`, `TUTOR_MODEL`
(ex.: `sonnet`), `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `OPENROUTER_PROVIDERS`, além de `PORT` e `ITALIANO_DB`.

## Voz e microfone

O app fala italiano (Piper) e transcreve o microfone (Whisper) **no seu computador**, em qualquer navegador e sem enviar
áudio para fora. Precisa do [`uv`](https://docs.astral.sh/uv/), que instala o resto sozinho; os modelos somam uns 530 MB.
Sem o `uv`, usa o que o navegador tiver: o Chrome tem voz e ditado do Google, o **Chromium não tem nenhum dos dois**.
Em Ajustes → Voz dá para testar os dois. O processo usa cerca de 1 GB de memória e sai após 10 minutos parado.

## No celular

`npm run celular` cria uma senha (guardada no `.env`) e um certificado, e mostra o endereço para abrir no celular,
no mesmo Wi-Fi. O computador precisa estar ligado para a aula; os **flashcards funcionam sem rede** e sincronizam depois.

- Instalar como app, revisar offline e usar o microfone exigem HTTPS confiável. Na 1ª vez, instale no celular o
  certificado indicado pelo comando. A autoridade é criada no seu computador e só vale para endereços de rede privada.
  Não compartilhe a pasta `data/tls/`.
- Se o celular não conectar, libere a porta 5443 no firewall. Se o IP do computador mudar, rode o comando de novo
  e abra o endereço novo (fixar o IP no roteador evita isso, porque o app instalado e os cartões ficam presos ao endereço).
- Sem `APP_PASSWORD`, o app só atende o próprio computador. Trocar a senha encerra todos os logins.

## A lista das 500

A meta conta só palavras de `src/parole.json`: uma seleção de palavras do dia a dia, ordenada por frequência em legendas
italianas ([FrequencyWords](https://github.com/hermitdave/FrequencyWords), CC BY-SA 4.0). O que você usar fora dela
fica no vocabulário como **extra**. O tutor recebe as próximas que faltam e puxa a conversa para elas.
Artigos e preposições contam uma vez só (*la*, *gli* → *il*) e verbos reflexivos valem pelo verbo base.

## Tutor: Claude ou OpenRouter

Para trocar, use **Ajustes → Tutor**, onde também se escolhem o **modelo** e o **esforço** do Claude (padrão: Opus, esforço baixo). Vale na hora, sem reiniciar.

- **Claude** (padrão): uma sessão do Claude Code por aula. A 1ª mensagem cria a sessão com o estado completo do banco.
  As seguintes usam `--resume` e mandam só a mensagem nova e um estado curto, então o histórico vem do cache.
  Se a sessão sumir, ela é recriada a partir do banco. As sessões ficam em `data/sessions/`.
  Para voltar ao modo antigo (uma chamada isolada por mensagem): `TUTOR_SESSION=off`.
- **OpenRouter**: troque `CHAVE_AQUI` em `OPENROUTER_API_KEY` no `.env` e reinicie.
  Os provedores seguem a ordem fixa de `OPENROUTER_PROVIDERS`, sem fallback, com `data_collection: deny` e sem raciocínio.

Passe o mouse no chip 📊 de cada resposta para ver tokens e custo. O resumo de cada aula, no Painel, mostra o total.
Se o modelo não mandar o bloco de registro, aparece **⚠ não gravou no banco** naquela resposta.

## Telas

- **Aula**: chat com o tutor, com o texto aparecendo ao vivo. **🔊 Ouvir sempre** lê cada resposta em voz alta. Cada resposta mostra as palavras novas, os flashcards criados e o contador.
  Selecione uma palavra ou a frase inteira, ou clique com o **botão direito**, para 🔊 ouvir, 🐢 ouvir devagar, abrir no Forvo, Google Tradutor,
  WordReference ou Reverso, ou criar um flashcard. 🎤 dita em italiano e para quando você termina de falar.
  (Shift + botão direito abre o menu do navegador.)
  **🎧 Treinar no ChatGPT voz** copia um roteiro com o seu vocabulário e abre o ChatGPT. Depois é só tocar no ícone de voz.
- **Painel**: progresso até 500, palavras novas por dia, sequência de dias, caixas, histórico das aulas.
  Na abertura, escolha conversa livre ou uma **situação** (bar, hotel, médico, entrevista…): o tutor vira o personagem e você tem objetivos a cumprir.
  Os **flashcards aparecem na aula**: até 5 no aquecimento, 1 a cada 4 mensagens e os erros da aula no fim. Não gastam tokens; dá para pular ou desligar em Ajustes → Estudo.
- **Palavras**: a **Lista das 500** (o que já usa, está em revisão ou falta) e as suas palavras, com busca, filtros, edição, e áudio e links externos para cada palavra.
  Em **Meus erros** fica o caderno de erros: o que você escreveu, o certo e quantas vezes. Acertar 3 vezes seguidas no treino marca como dominado.
- **Histórias**: textos curtos escritos para o seu nível, com áudio, tradução, 3 palavras novas e perguntas. Só criar a história gasta tokens.
- **Flashcards**: sistema de caixas (Leitner): caixa 1 todo dia, 2 a cada 2 dias, 3 a cada 4, 4 a cada 8, 5 aprendida.
  Treinos: cartão, completar a lacuna, ditado e montar a frase; **Misto** alterna. Todos movem as mesmas caixas.
  Responda digitando ou falando, ouça a palavra e grave a sua voz para comparar. Atalhos: espaço vira o cartão, 1 = errei, 2 = acertei, Enter aceita a correção.
- **Ajustes**: regras do tutor (auto-melhora), meta diária, voz e velocidade, e importação de um bloco `SALVAR` antigo.

## Usar no terminal com o Claude Code

`SKILL.md` é a versão da skill que lê e grava no mesmo banco pelo `cli.js`
(`node cli.js` sem argumentos lista os comandos). Para instalar:
`ln -s ~/Documents/italiano-500 ~/.claude/skills/italiano-500`.
A skill antiga, com o bloco SALVAR, está em `SKILL.sem-banco.md`.

## Backup

Feche o app e copie `data/italiano.db` (com ele aberto, copie também os arquivos `-wal` e `-shm`).
