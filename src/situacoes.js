// Situações reais: o tutor faz um papel e o aluno tem uma missão. A ordem dos objetivos é o índice gravado no banco.
export const SITUACOES = [
  { id: 'bar', icone: '☕', nome: 'No bar', papel: 'barista de um bar em Roma', objetivos: ['Cumprimentar e pedir uma bebida', 'Pedir algo para comer', 'Perguntar quanto custa e pagar'] },
  { id: 'ristorante', icone: '🍝', nome: 'No restaurante', papel: 'garçom de uma trattoria', objetivos: ['Pedir uma mesa e dizer para quantas pessoas', 'Pedir um prato e uma bebida', 'Fazer uma pergunta sobre o prato', 'Pedir a conta'] },
  { id: 'albergo', icone: '🏨', nome: 'Check-in no hotel', papel: 'recepcionista de um hotel em Florença', objetivos: ['Dizer que tem uma reserva e o seu nome', 'Dizer quantas noites vai ficar', 'Perguntar o horário do café da manhã', 'Resolver um problema no quarto'] },
  { id: 'stazione', icone: '🚆', nome: 'Na estação', papel: 'atendente da bilheteria da estação de Milão', objetivos: ['Dizer para onde quer ir', 'Escolher o dia e a hora do trem', 'Perguntar o preço e comprar a passagem'] },
  { id: 'strada', icone: '🗺️', nome: 'Pedir informação na rua', papel: 'morador de Nápoles que passa na rua', objetivos: ['Chamar a pessoa com educação', 'Perguntar onde fica um lugar', 'Confirmar o caminho com suas palavras', 'Agradecer e se despedir'] },
  { id: 'negozio', icone: '👕', nome: 'Comprar roupa', papel: 'vendedor de uma loja de roupas', objetivos: ['Dizer o que procura', 'Falar de cor ou tamanho', 'Dizer se gostou ou não', 'Perguntar o preço e decidir'] },
  { id: 'medico', icone: '🩺', nome: 'No médico', papel: 'médico em um consultório', objetivos: ['Dizer o que está sentindo', 'Dizer desde quando', 'Entender e repetir o que precisa fazer'] },
  { id: 'colloquio', icone: '💼', nome: 'Entrevista de emprego', papel: 'recrutador de uma empresa italiana', objetivos: ['Apresentar-se', 'Contar o que você faz ou já fez', 'Dizer por que quer o trabalho', 'Fazer uma pergunta sobre a vaga'] },
  { id: 'amici', icone: '🎉', nome: 'Conhecer alguém na festa', papel: 'pessoa simpática que você acabou de conhecer em uma festa', objetivos: ['Apresentar-se', 'Perguntar três coisas sobre a pessoa', 'Falar do que você gosta', 'Combinar algo para outro dia'] },
];
export const situacaoDe = (id) => SITUACOES.find((s) => s.id === id) ?? null;
