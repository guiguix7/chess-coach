/**
 * Conteúdo curado de treinamento (Fase 4).
 *
 * - Os exercícios táticos e de final (CURATED_PUZZLES) foram conferidos com o
 *   Stockfish: a linha-solução é legal (chess.js) e o primeiro lance é o melhor
 *   lance do motor. Ver test/training-content.test.ts.
 * - As aberturas têm os lances validados por chess.js no mesmo teste.
 * - As lições são texto didático curto, sem dados inventados.
 */

export type CuratedCategory =
  | 'mate-em-1'
  | 'mate-em-2'
  | 'garfo'
  | 'cravada'
  | 'espeto'
  | 'ataque-descoberto'
  | 'desvio'
  | 'sacrificio'
  | 'atracao'
  | 'sobrecarga'
  | 'eliminacao-defesa'
  | 'defensivas'
  | 'redes-mate'
  | 'xeques-descobertos'
  | 'final';

export interface CuratedPuzzle {
  key: string;
  category: CuratedCategory;
  difficulty: number;
  title: string;
  objective: string;
  hint: string;
  fen: string;
  /** Linha alternada: lance do jogador, resposta, lance do jogador... em SAN. */
  solution: string[];
  /** Primeiros lances alternativos aceitos (igualmente vencedores segundo o Stockfish). */
  alternatives?: string[];
  explanation: string;
  concept: string;
}

export const CURATED_PUZZLES: readonly CuratedPuzzle[] = [
  {
    key: 'mate-torre-fila-8',
    category: 'mate-em-1',
    difficulty: 1,
    title: 'Mate na oitava linha',
    objective: 'As brancas jogam. Dê xeque-mate em um lance.',
    hint: 'O rei preto está preso atrás dos próprios peões. Qual peça pode atacar a oitava linha?',
    fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1',
    solution: ['Ra8#'],
    explanation:
      'A torre vai para a8 e ataca o rei na oitava linha. Os peões em f7, g7 e h7 bloqueiam a fuga do próprio rei, por isso é xeque-mate.',
    concept: 'Mate na oitava linha (fila de fundo)',
  },
  {
    key: 'mate-dama-fila-8',
    category: 'mate-em-1',
    difficulty: 1,
    title: 'Dama na oitava linha',
    objective: 'As brancas jogam. Dê xeque-mate em um lance.',
    hint: 'Use a mesma ideia do mate na oitava linha, agora com a dama.',
    fen: '6k1/5ppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1',
    solution: ['Qd8#'],
    explanation:
      'A dama vai para d8 e ataca o rei pela oitava linha. Os peões em f7, g7 e h7 bloqueiam as casas de fuga do rei preto.',
    concept: 'Mate na oitava linha com dama',
  },
  {
    key: 'garfo-cavalo',
    category: 'garfo',
    difficulty: 2,
    title: 'Garfo de cavalo com xeque',
    objective: 'As brancas jogam. Encontre o lance que ganha material com um garfo.',
    hint: 'Procure uma casa onde o cavalo ataque o rei e uma torre ao mesmo tempo.',
    fen: 'r3k2r/pp3ppp/8/3N4/8/8/PPP2PPP/4K3 w - - 0 1',
    solution: ['Nc7+', 'Kd7', 'Nxa8', 'Rxa8'],
    explanation:
      'Nc7+ dá xeque no rei em e8 e ataca a torre de a8 ao mesmo tempo. O rei precisa sair do xeque e o cavalo captura a torre. A torre de h8 recaptura em a8, mas a troca de cavalo por torre deixa as brancas com vantagem de material.',
    concept: 'Garfo real (cavalo atacando rei e torre)',
  },
  {
    key: 'cravada-coluna',
    category: 'cravada',
    difficulty: 2,
    title: 'Dama cravada na coluna',
    objective: 'As brancas jogam. Aproveite a dama e o rei pretos alinhados na coluna.',
    hint: 'A dama preta não pode sair da coluna sem expor o rei. O que acontece se a torre capturar a dama?',
    fen: '4k3/8/4q3/8/8/8/8/4R2K w - - 0 1',
    solution: ['Rxe6+', 'Kd7'],
    explanation:
      'A dama preta está entre a torre de e1 e o rei de e8: ela está cravada na coluna. Rxe6+ captura a dama com xeque, e o rei não pode recapturar porque está longe. Uma peça cravada ao rei não pode abandonar a linha.',
    concept: 'Cravada na coluna explorada por captura',
  },
  {
    key: 'final-rei-ativo',
    category: 'final',
    difficulty: 3,
    title: 'Oposição no final de rei e peão',
    objective:
      'As brancas jogam. Só um lance mantém a vitória: encontre-o e siga a linha até o rei branco ficar à frente do peão.',
    hint: 'Cuidado: aproximar o rei de forma errada ou avançar o peão cedo permite ...Ke6 e o empate. Pense em oposição e casas-chave.',
    fen: '8/8/5k2/8/8/3KP3/8/8 w - - 0 1',
    solution: ['Kd4', 'Ke6', 'Ke4', 'Kd6', 'Kf5', 'Ke7', 'Ke5', 'Kd7'],
    explanation:
      'Kd4 é o único lance que mantém a vitória: as brancas tomam a oposição e garantem a chegada do rei às casas-chave à frente do peão. Se o rei ou o peão avançarem cedo demais, as pretas jogam ...Ke6 e seguram o empate. Na linha, o rei branco conduz a posição até ficar à frente do peão na quinta fileira, com o rei preto sem acesso às casas-chave.',
    concept: 'Final de rei e peão: oposição e casas-chave',
  },
  {
    key: 'final-torre-peao',
    category: 'final',
    difficulty: 3,
    title: 'Peão apoiado pela torre',
    objective:
      'As brancas jogam. Encontre o lance que inicia a corrida do peão até a promoção e o mate.',
    hint: 'O peão de b2 está longe do rei preto. A torre em d2 controla a segunda linha e protege o avanço.',
    fen: '8/8/8/8/8/2K5/1P1R4/6k1 w - - 0 1',
    solution: ['b4', 'Kh1', 'b5', 'Kg1', 'b6', 'Kf1', 'b7', 'Ke1', 'b8=Q', 'Kf1', 'Qb1#'],
    alternatives: ['Rc2'],
    explanation:
      'b4 inicia o avanço do peão. O rei preto tenta se aproximar, mas a torre em d2 controla a segunda linha e tira as casas de fuga do rei. O peão promove em b8 e a dama dá mate em b1.',
    concept: 'Peão passado apoiado por torre',
  },
  {
    key: 'mate-em-dois-dama-cavalo',
    category: 'mate-em-2',
    difficulty: 3,
    title: 'Dama e cavalo em dois lances',
    objective: 'As brancas jogam. Dê xeque-mate em dois lances.',
    hint: 'O peão de f7 é o guarda da oitava linha. O cavalo em g5 protege a casa de captura.',
    fen: '6k1/5ppp/8/6NQ/8/8/5PPP/6K1 w - - 0 1',
    solution: ['Qxf7+', 'Kh8', 'Qe8#'],
    explanation:
      'Qxf7+ captura o peão que protegia a oitava linha, e o cavalo de g5 impede Kxf7. O rei é obrigado a ir para h8 e Qe8# dá mate: a dama controla g8 e h8, e os próprios peões de g7 e h7 fecham a fuga do rei.',
    concept: 'Mate em dois na oitava linha com dama e cavalo',
  },
  {
    key: 'espeto-coluna-dama',
    category: 'espeto',
    difficulty: 2,
    title: 'Espeto na coluna do rei',
    objective: 'As brancas jogam. Atraia o rei para a coluna e capture a dama atrás dele.',
    hint: 'A dama preta está alinhada com o rei na coluna d, mas há casas entre eles.',
    fen: '3q4/8/8/3k4/8/8/5PPP/1R4K1 w - - 0 1',
    solution: ['Rd1+', 'Kc5', 'Rxd8'],
    explanation:
      'Rd1+ ataca o rei de d5 pela coluna. O rei precisa sair da coluna (na linha, Kc5); depois o espeto se completa com Rxd8, capturando a dama que estava atrás do rei. Um espeto é o oposto da cravada: a peça de maior valor fica na frente e precisa se mover.',
    concept: 'Espeto (skewer) de rei e dama na mesma coluna',
  },
  {
    key: 'ataque-descoberto-xeque-duplo',
    category: 'ataque-descoberto',
    difficulty: 3,
    title: 'Xeque duplo com ataque descoberto',
    objective:
      'As brancas jogam. Saia com o cavalo da frente da torre, ganhe a dama e siga a linha até as pretas recapturarem.',
    hint: 'O cavalo em e4 tapa a torre de e1. Procure um xeque do cavalo que também libere a torre.',
    fen: '2q1k3/7p/8/8/4N3/8/6PP/4R1K1 w - - 0 1',
    solution: ['Nd6+', 'Kd7', 'Nxc8', 'Kxc8'],
    explanation:
      'Nd6+ é xeque duplo: o cavalo ataca o rei de e8 e, ao sair da coluna e, libera a torre de e1 sobre o mesmo rei. A dama de c8 está atacada pelo cavalo em d6, que a captura em seguida. As pretas recapturam o cavalo em c8, mas a troca de cavalo por dama vence material.',
    concept: 'Xeque duplo com ataque descoberto',
  },
  {
    key: 'desvio-dama-mate-fila-8',
    category: 'desvio',
    difficulty: 2,
    title: 'Desvie a dama e dê mate',
    objective:
      'As brancas jogam. Entregue a dama para desviar a dama preta da oitava linha e dê mate em seguida.',
    hint: 'A dama preta em d8 é a única peça que impede o mate na oitava linha. A torre de e1 espera atrás.',
    fen: '3q2k1/5ppp/8/8/8/8/4QPPP/4R1K1 w - - 0 1',
    solution: ['Qe8+', 'Qxe8', 'Rxe8#'],
    explanation:
      'Qe8+ entrega a dama para desviar a dama preta de d8. Ela precisa capturar em e8; então Rxe8# dá mate na oitava linha: a torre domina a linha e os peões de f7, g7 e h7 bloqueiam a fuga do rei.',
    concept: 'Desvio (deflection) para liberar a oitava linha',
  },
  {
    key: 'sacrificio-dama-afogado',
    category: 'sacrificio',
    difficulty: 3,
    title: 'Dama sacrificada, mate afogado',
    objective: 'As brancas jogam. Entregue a dama para forçar o mate em dois lances.',
    hint: 'A torre preta em f8 é a única defensora da oitava linha. O bispo de c4 protege g8.',
    fen: '5r1k/6pp/8/3Q2N1/2B5/8/5PPP/6K1 w - - 0 1',
    solution: ['Qg8+', 'Rxg8', 'Nf7#'],
    explanation:
      'Qg8+ entrega a dama para desviar a torre de f8. A torre precisa capturar em g8 (Kxg8 é impossível porque o bispo de c4 protege g8) e Nf7# dá mate afogado: o rei de h8 fica cercado pela própria torre em g8 e pelos peões de g7 e h7.',
    concept: 'Sacrifício de dama para mate afogado',
  },
  {
    key: 'atracao-rainha-b8',
    category: 'atracao',
    difficulty: 3,
    title: 'Atração do rei para a oitava linha',
    objective:
      'As brancas jogam. Sacrifique a dama para atrair o rei preto e dar mate com a torre.',
    hint: 'A dama de e5 e a torre de b8 estão na mesma diagonal. O bispo de a5 controla c7, a única fuga depois do sacrifício.',
    fen: 'kr6/pp6/8/B3Q3/8/8/8/3R2K1 w - - 0 1',
    solution: ['Qxb8+', 'Kxb8', 'Rd8#'],
    explanation:
      'Qxb8+ captura a torre e entrega a dama para atrair o rei de a8 para b8. Kxb8 é forçado: o rei não tem outra casa (a7 e b7 estão ocupados pelos próprios peões) e não há outra peça para recapturar. Rd8# domina a oitava linha; o bispo de a5 controla c7, que seria a única fuga do rei em b8, e os peões de a7 e b7 fecham as demais casas.',
    concept: 'Atração do rei para a oitava linha com sacrifício de dama',
  },
  {
    key: 'sobrecarga-dama-b6',
    category: 'sobrecarga',
    difficulty: 3,
    title: 'Dama sobrecarregada na oitava linha',
    objective: 'As brancas jogam. Ganhe a torre explorando a dama sobrecarregada.',
    hint: 'A dama de d8 é a única defensora da torre de b6 e também da casa e8. O que acontece se a torre de b6 for capturada?',
    fen: '3q2k1/5ppp/1r6/8/8/8/5Q2/4R2K w - - 0 1',
    solution: ['Qxb6', 'Qxb6', 'Re8#'],
    explanation:
      'Qxb6 captura a torre defendida pela dama de d8. A dama preta está sobrecarregada: precisa defender a torre em b6 e a casa e8, onde a torre branca ameaça mate. Na linha do exercício, se Qxb6 recapturar, Re8# domina a oitava linha e os peões de f7, g7 e h7 prendem o rei. Contra a melhor defesa as pretas ainda podem dar xeques (Qh4+), mas a torre está perdida e o Stockfish avalia a posição com cerca de +1,9 para as brancas.',
    concept: 'Sobrecarga: dama defendendo a torre e a casa de mate',
  },
  {
    key: 'eliminacao-defesa-bispo',
    category: 'eliminacao-defesa',
    difficulty: 3,
    title: 'Elimine o bispo que guarda a oitava linha',
    objective: 'As brancas jogam. Elimine a defesa e dê mate em seguida.',
    hint: 'O bispo de c7 é a única peça que pode recapturar a dama na oitava linha. A torre de e1 espera atrás.',
    fen: '3q2k1/2b2ppp/8/8/8/3Q4/8/4R1K1 w - - 0 1',
    solution: ['Qxd8+', 'Bxd8', 'Re8#'],
    explanation:
      'Qxd8+ captura a dama preta e dá xeque na oitava linha. O bispo de c7 é o único defensor que pode recapturar: Bxd8 é forçado. Re8# domina a oitava linha; os peões de f7, g7 e h7 bloqueiam as fugas do rei em g8, e o bispo em d8 não consegue bloquear f8 nem capturar a torre.',
    concept: 'Eliminação da defesa: captura da dama e do bispo defensor',
  },
  {
    key: 'defensiva-estalque-dama',
    category: 'defensivas',
    difficulty: 4,
    title: 'Sacrifício para salvar com afogamento',
    objective: 'As brancas jogam. Salve o empate com um sacrifício de dama.',
    hint: 'As brancas estão perdidas, mas o rei branco pode ficar sem lances legais. Procure um xeque que obrigue o rei preto a capturar a dama.',
    fen: '8/q7/8/7Q/5pn1/6k1/5pr1/7K w - - 0 1',
    solution: ['Qh3+', 'Kxh3'],
    explanation:
      'Qh3+ entrega a dama e obriga Kxh3. O rei preto passa a defender a torre de g2, e o rei branco em h1 fica sem lance legal e sem estar em xeque: g1 é atacado pela torre e pelo peão de f2, g2 está ocupado pela torre defendida pelo rei e h2 é controlado pela torre e pelo rei. É empate por afogamento (stalemate), salvando um final perdido; os outros xeques de dama avaliados pelo Stockfish dão vantagem decisiva às pretas.',
    concept: 'Tática defensiva: sacrifício de dama para forçar o afogamento',
  },
  {
    key: 'rede-mate-dama-bispo',
    category: 'redes-mate',
    difficulty: 3,
    title: 'Rede de mate com dama, bispo e cavalo',
    objective: 'As brancas jogam. Construa a rede de mate em dois lances.',
    hint: 'Capture o peão de f7 com xeque: o cavalo de g5 protege a dama e cobre h7. Depois o bispo de c3 entra em g7 protegido pela dama.',
    fen: '6k1/5ppp/8/6NQ/8/2B5/8/6K1 w - - 0 1',
    solution: ['Qxf7+', 'Kh8', 'Bxg7#'],
    explanation:
      'Qxf7+ captura o peão e dá xeque; o cavalo de g5 protege a dama, o rei não pode ir para f8 (controlado pela dama em f7) e g7 está ocupado pelo próprio peão, então Kh8 é forçado. Bxg7# fecha a rede: o bispo captura g7 protegido pela dama em f7, o cavalo de g5 cobre h7 e a dama cobre g8, deixando o rei de h8 sem casas de fuga.',
    concept: 'Rede de mate com dama, bispo e cavalo',
  },
  {
    key: 'descoberto-cavalo-f6',
    category: 'xeques-descobertos',
    difficulty: 3,
    title: 'Xeque descoberto com ataque à dama',
    objective:
      'As brancas jogam. Saia com o cavalo da frente da torre, descubra xeque e ataque a dama.',
    hint: 'O cavalo de d5 tapa a torre de d1 na coluna d. Procure um salto que dê xeque descoberto e ataque a dama de e8.',
    fen: '3kq3/8/8/3N4/8/8/8/3R2K1 w - - 0 1',
    solution: ['Nf6+', 'Kc7', 'Nxe8+', 'Kc8'],
    explanation:
      'Nf6+ sai da coluna d e descobre o xeque da torre de d1 no rei de d8; ao mesmo tempo o cavalo em f6 ataca a dama de e8. O rei precisa sair do xeque (Kc7 na linha) e Nxe8+ captura a dama com xeque no rei de c7. As pretas perdem a dama, e a torre de d1 continua dominando a coluna aberta.',
    concept: 'Xeque descoberto com ataque simultâneo à dama',
  },
];

export interface OpeningLine {
  id: string;
  name: string;
  family: 'aberta' | 'semiaberta' | 'fechada';
  moves: string[];
  ideas: string[];
  plans: string[];
  commonMistakes: string[];
  trap?: { moves: string[]; note: string };
}

export const OPENINGS: readonly OpeningLine[] = [
  {
    id: 'italiana',
    name: 'Abertura Italiana',
    family: 'aberta',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'],
    ideas: [
      'Ocupa o centro com e4 e desenvolve cavalo e bispo com objetivo claro.',
      'O bispo em c4 mira a casa f7, o ponto mais frágil do lado preto.',
      'Prepara o roque curto com desenvolvimento rápido.',
    ],
    plans: [
      'Completar o desenvolvimento com Nc3, O-O e d4 ou c3 para formar o centro de peões.',
      'Se as pretas jogarem ...Nf6, o avanço d4 pressiona o centro; evitar Ng5 precipitado sem cálculo.',
      'Usar a coluna e aberta depois de d4 para pressionar o rei adversário.',
    ],
    commonMistakes: [
      'Mover o mesmo bispo várias vezes antes de terminar o desenvolvimento.',
      'Lançar Ng5 sem calcular ...d5 e a resposta no centro.',
    ],
    trap: {
      moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5', 'd5', 'exd5', 'Nxd5', 'Nxf7'],
      note:
        'Se as pretas capturarem o peão com Nxd5, Nxf7 inicia o Ataque do Fígado Frito: o rei é arrastado para o centro e as brancas recuperam o material com forte ataque.',
    },
  },
  {
    id: 'espanhola',
    name: 'Abertura Espanhola (Ruy Lopez)',
    family: 'aberta',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'],
    ideas: [
      'Ataca o cavalo de c6, que defende o peão de e5.',
      'Mantém pressão no centro sem fixar a estrutura cedo.',
      'É uma das aberturas mais sólidas e duradouras para as brancas.',
    ],
    plans: [
      'Trocar em c6 no momento certo para criar fraqueza nos peões pretos.',
      'Completar com O-O, Re1, c3 e d4, construindo um centro forte.',
      'Se as pretas jogarem ...a6, decidir entre Ba4 (manter a pressão) ou Bxc6 (trocar).',
    ],
    commonMistakes: [
      'Trocar o bispo cedo sem ganhar nada com isso.',
      'Jogar d4 cedo demais antes de garantir o roque e a segurança da dama.',
    ],
  },
  {
    id: 'escocesa',
    name: 'Abertura Escocesa',
    family: 'aberta',
    moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4', 'exd4', 'Nxd4'],
    ideas: [
      'Abre a coluna d para desenvolvimento rápido.',
      'O cavalo em d4 ocupa uma casa central importante.',
      'Leva a posições claras, fiéis aos princípios de desenvolvimento.',
    ],
    plans: [
      'Desenvolver com Nc3, Be3, Qd2 e O-O-O ou O-O conforme a estrutura.',
      'Pressionar d6 ou c6 com o bispo em e3 e as torres nas colunas abertas.',
    ],
    commonMistakes: [
      'Fazer várias movimentações da dama no centro e expor o rei.',
      'Trocar peças sem melhorar a estrutura de peões.',
    ],
  },
  {
    id: 'siciliana',
    name: 'Defesa Siciliana',
    family: 'semiaberta',
    moves: ['e4', 'c5'],
    ideas: [
      'As pretas evitam a simetria e atacam o centro pela lateral.',
      'A coluna c pode se abrir depois de ...cxd4, dando contra-jogo rápido.',
      'Dá às pretas posições desequilibradas e cheias de planos para vencer, não só empatar.',
    ],
    plans: [
      'Preparar ...d6 e ...Nf6, escolher entre ...e5 (estrutura travada) ou ...e6 (estrutura flexível).',
      'Contra-atacar na ala da dama com avanços de peões ...b5 ou ...a6.',
      'Trocar em d4 quando isso abrir a coluna c para a torre.',
    ],
    commonMistakes: [
      'Enfraquecer casas escuras com peões avançados sem necessidade.',
      'Deixar o rei no centro quando as brancas atacam rápido com f4 ou g4.',
    ],
  },
  {
    id: 'francesa',
    name: 'Defesa Francesa',
    family: 'semiaberta',
    moves: ['e4', 'e6'],
    ideas: [
      'As pretas respondem ao centro com ...d5 no lance seguinte.',
      'A estrutura tende a formar cadeias de peões que definem a ala de ataque de cada lado.',
      'É uma defesa sólida, com contra-ataque no centro e na ala da dama.',
    ],
    plans: [
      'Completar com ...d5, ...Nf6, ...c5 e pressionar o peão de d4 nas brancas.',
      'Resolver o bispo de casas claras (c8), que costuma ficar preso atrás dos peões, jogando ...b6 ou ...Bd7/...Be7 conforme a estrutura.',
      'Jogar ...f6 para desafiar o centro quando o cavalo em e5 estiver bem apoiado.',
    ],
    commonMistakes: [
      'Deixar o bispo de c8 apagado durante toda a partida.',
      'Avançar todos os peões da ala da dama e criar casas fracas no próprio campo.',
    ],
  },
  {
    id: 'caro-kann',
    name: 'Defesa Caro-Kann',
    family: 'semiaberta',
    moves: ['e4', 'c6'],
    ideas: [
      'Prepara ...d5 sem fechar o bispo de casas claras como na Francesa.',
      'Estrutura sólida, com espaço para desenvolver o bispo de c8 para f5.',
      'Aceita uma pequena vantagem de espaço das brancas em troca de solidez.',
    ],
    plans: [
      'Depois de ...d5 e ...dxe4, capturar com a dama ou com o cavalo conforme a estrutura e desenvolver com ...Bf5 ou ...Nf6.',
      'Completar com ...e6, ...Nd7 e ...Be7, procurando ...c5 para atacar o centro.',
    ],
    commonMistakes: [
      'Trocar peças sem desenvolver o bispo de c8.',
      'Empurrar peões da ala do rei e abrir o próprio roque.',
    ],
  },
  {
    id: 'gambito-dama',
    name: 'Gambito da Dama',
    family: 'fechada',
    moves: ['d4', 'd5', 'c4'],
    ideas: [
      'As brancas oferecem um peão para desviar o peão de d5 do centro.',
      'Se as pretas não aceitarem, as brancas ganham espaço e controle do centro.',
      'O jogo costuma ter planos posicionais claros e menos táticas imediatas.',
    ],
    plans: [
      'Recuperar o peão de c4 com e3, Bxc4 ou Qa4+, conforme a resposta das pretas.',
      'Desenvolver com Nc3, Nf3, Bg5 ou Bf4, O-O e torres em c1/d1.',
      'Pressionar a coluna c e a casa d5 com as peças.',
    ],
    commonMistakes: [
      'Tentar manter o peão extra com ...b5 cedo demais e enfraquecer a ala da dama.',
      'Atacar antes de terminar o desenvolvimento.',
    ],
  },
  {
    id: 'india-rei',
    name: 'Defesa Índia do Rei',
    family: 'fechada',
    moves: ['d4', 'Nf6', 'c4', 'g6'],
    ideas: [
      'As pretas não ocupam o centro com peões cedo; primeiro controlam e depois atacam.',
      'O bispo em g7 pressiona a grande diagonal e o centro.',
      'É uma defesa hipermoderna, que aceita espaço branco para contra-atacar.',
    ],
    plans: [
      'Completar com ...Bg7, O-O, ...d6 e decidir entre ...e5 e ...c5 conforme o centro branco.',
      'Se as brancas avançarem muito os peões, atacar o centro com ...c5 e ...Nc6 ou ...e5.',
      'Usar o bispo de g7 e a dama para pressionar d4 e a ala da dama.',
    ],
    commonMistakes: [
      'Jogar ...e5 cedo sem preparação e entregar casas fracas em d6 e f6.',
      'Fechar o centro sem ter um plano de contra-jogo nas alas.',
    ],
  },
];

export interface Lesson {
  id: string;
  area: 'estrategia' | 'final';
  title: string;
  summary: string;
  points: string[];
  exampleFen?: string;
}

export const LESSONS: readonly Lesson[] = [
  {
    id: 'estrutura-de-peoes',
    area: 'estrategia',
    title: 'Estrutura de peões',
    summary: 'Os peões não voltam. Por isso, a estrutura que eles formam define os planos do resto da partida.',
    points: [
      'A estrutura de peões decide onde as peças ficam ativas e onde faltam casas.',
      'Peões fracos (isolados, dobrados ou atrasados) precisam de defesa; peões fortes limitam as peças adversárias.',
      'Escolha as trocas de peças pensando em como a estrutura resultante favorece suas peças.',
      'Antes de avançar um peão, verifique quais casas ele deixa para trás.',
    ],
  },
  {
    id: 'peoes-isolados-dobrados-passados',
    area: 'estrategia',
    title: 'Peões isolados, dobrados e passados',
    summary: 'Três formações comuns e o plano correto para cada uma.',
    points: [
      'Peão isolado: não tem peões próprios nas colunas vizinhas. Pode ser fraco em finais, mas dá casas ativas e espaço no meio-jogo.',
      'Peões dobrados: dois peões na mesma coluna. São menos móveis; procure abrir colunas e evitar trocas que os deixem como alvo.',
      'Peão passado: não há peão adversário que possa impedir sua promoção. No final, apoiar seu avanço costuma decidir a partida.',
      'Contra um peão passado, bloqueie com o rei ou com uma peça e procure criar contra-jogo.',
    ],
  },
  {
    id: 'colunas-abertas',
    area: 'estrategia',
    title: 'Colunas abertas e semiabertas',
    summary: 'Torres precisam de colunas sem peões para atuar.',
    points: [
      'Coloque as torres em colunas abertas (sem peões) ou semiabertas (só com peões do adversário).',
      'Dispute a coluna aberta; a torre que permanece nela costuma ser mais ativa.',
      'A torre na sétima fileira incomoda os peões adversários e amarra as peças à defesa.',
      'Duas torres na mesma coluna aberta dobram a pressão.',
    ],
  },
  {
    id: 'controle-do-centro',
    area: 'estrategia',
    title: 'Controle do centro',
    summary: 'Quem controla o centro leva peças mais rápido de uma ala à outra.',
    points: [
      'As casas centrais (d4, e4, d5, e5) são as mais valiosas: peças nelas têm mais casas de destino.',
      'Controle não é só ocupar: atacar o centro com peões e peças também conta.',
      'Quando o centro está estável, ataque nas alas; quando está fechado, jogue na ala em que você tem espaço.',
      'Evite fixar peões centrais sem necessidade: eles ficam expostos a ataques.',
    ],
  },
  {
    id: 'desenvolvimento-seguranca-rei',
    area: 'estrategia',
    title: 'Desenvolvimento e segurança do rei',
    summary: 'Na abertura, termine o desenvolvimento e tire o rei do centro antes de atacar.',
    points: [
      'Desenvolva cavalos e bispos para casas úteis; não mova a mesma peça duas vezes sem motivo.',
      'Não coloque a dama cedo no centro: ela vira alvo de ganho de tempo.',
      'Faça o roque assim que possível e evite mover os peões à frente do rei sem uma razão concreta.',
      'Ataques prematuros com o rei no centro costumam abrir linhas contra você mesmo.',
    ],
  },
  {
    id: 'casas-fracas',
    area: 'estrategia',
    title: 'Casas fracas e casas de invasão',
    summary: 'Casas que não podem mais ser defendidas por peões são imãs para as peças adversárias.',
    points: [
      'Uma casa é fraca quando nenhum peão pode mais defendê-la. Casas de cor oposta ao seu bispo são especialmente perigosas.',
      'Cavaleiros adoram casas fracas: de lá, ameaçam várias casas e não podem ser expulsos por peões.',
      'Casa de invasão é uma casa fraca avançada, perto do rei ou dos peões adversários.',
      'Evite avanços de peões que criem casas fracas sem compensação.',
    ],
  },
  {
    id: 'atividade-coordenacao',
    area: 'estrategia',
    title: 'Atividade e coordenação das peças',
    summary: 'Peças ativas e trabalhando juntas valem mais do que uma peça bem colocada isolada.',
    points: [
      'Pergunte qual peça está menos ativa e procure uma casa melhor para ela.',
      'Cada peça deve ter um papel: atacar, defender uma fraqueza ou controlar uma casa-chave.',
      'Trocar uma peça ativa adversária por uma sua pouco ativa geralmente é bom negócio.',
      'Sacrifícios só fazem sentido quando o ataque tem peças suficientes para continuar.',
    ],
  },
  {
    id: 'profilaxia-planos',
    area: 'estrategia',
    title: 'Profilaxia e planos',
    summary: 'Antes de executar seu plano, pergunte o que o adversário quer jogar.',
    points: [
      'Profilaxia é impedir o plano adversário com um lance tranquilo, sem criar fraquezas.',
      'Formule um plano curto e concreto: melhorar a peça menos ativa, criar uma fraqueza ou abrir uma coluna.',
      'Se não houver plano imediato, melhore a posição das peças e espere o adversário se comprometer.',
      'Reavalie o plano depois de cada troca ou mudança de estrutura.',
    ],
  },
  {
    id: 'final-rei-peao',
    area: 'final',
    title: 'Rei e peão contra rei',
    summary: 'A base dos finais: o rei precisa caminhar à frente do peão e conquistar casas-chave.',
    points: [
      'Leve o rei à frente do peão. O peão avança depois, com o apoio do rei.',
      'Casas-chave são as casas à frente do peão cuja conquista pelo rei garante a promoção.',
      'Oposição: quando os reis ficam frente a frente separados por uma casa, quem deve jogar tende a ceder. O rei adversário não pode recuar indefinidamente.',
      'Empate típico: o rei adversário chega à casa de promoção e o peão de torre não pode ser convertido.',
      'Regra do quadrado: para ver se o rei adversário alcança o peão, desenhe o quadrado entre o peão e a casa de promoção. Se o rei adversário estiver dentro dele e for sua vez, ele alcança.',
    ],
    exampleFen: '4k3/8/4K3/4P3/8/8/8/8 w - - 0 1',
  },
  {
    id: 'final-torres',
    area: 'final',
    title: 'Finais de torres',
    summary: 'São os finais mais frequentes. A torre ativa vale mais do que um peão.',
    points: [
      'Coloque a torre em uma coluna aberta atrás do peão passado adversário para dar xeque pela lateral.',
      'Posição de Lucena: rei na casa de promoção, peão na sétima e torre defendendo o peão; a ideia é expulsar o rei adversário com uma ponte de torre e promover.',
      'Defesa de Philidor: torre na terceira fileira impede o avanço do rei adversário e segura o final com jogo preciso.',
      'Rei cortado: uma torre na penúltima fileira afasta o rei adversário e ganha tempos preciosos.',
      'Evite torres passivas em finais de vários peões: atividade é o fator mais importante.',
    ],
  },
  {
    id: 'final-bispos-cavalos',
    area: 'final',
    title: 'Finais de bispos e cavalos',
    summary: 'O bispo é forte em posições abertas; o cavalo brilha com peões dos dois lados.',
    points: [
      'Bispo contra cavalo: procure colocar peões em casas da cor oposta ao seu bispo e fechar o jogo para o bispo adversário.',
      'Bispo mau: bispo bloqueado pelos próprios peões. Muitas vezes vale trocá-lo.',
      'Bispos de cores opostas facilitam o empate mesmo com um peão de diferença.',
      'Cavalo precisa de postos avançados: peões que controlam casas da cor do bispo adversário ajudam.',
    ],
  },
  {
    id: 'final-damas-empates',
    area: 'final',
    title: 'Finais de damas e empates teóricos',
    summary: 'Damas dão xeque perpétuo com facilidade; conheça os empates que salvam partidas.',
    points: [
      'Com damas no tabuleiro, o rei adversário frequentemente não tem abrigo: xeque perpétuo é um empate comum.',
      'Dama contra peão na sétima: a dama quase sempre para o peão, mas precisa evitar empates por afogamento.',
      'Torre e peão contra torre: vários casos são empate teórico; não se apresse em ganhar um peão extra se isso levar a um final de empate.',
      'Afogamento é empate: se o adversário só tem o rei e nenhum lance legal sem xeque, a partida está empatada.',
    ],
  },
];
