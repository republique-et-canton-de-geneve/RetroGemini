/**
 * The icebreaker questions, each in both languages and in a category
 * (docs/agents/content-library.md). Content, like the templates: the question
 * is written onto the retro and follows its template language.
 *
 * The first twenty are the questions the product always had, in their order
 * and their exact words (`__tests__/retroTemplates.test.ts` pins them): a
 * question carried over from the previous retro is recognised by its place in
 * the list, so an entry never moves and a new one goes at the end. English and
 * French side by side make a question translated in one language only a
 * compile error. Apostrophes are typographic (’) in both languages, as the
 * older questions mostly were.
 */

export type IcebreakerCategory = 'get_to_know' | 'fun' | 'team' | 'check_in' | 'work' | 'remote' | 'deeper';

/** The order the facilitator's category list shows them in. */
export const ICEBREAKER_CATEGORIES: readonly IcebreakerCategory[] = ['get_to_know', 'fun', 'team', 'check_in', 'work', 'remote', 'deeper'];

export interface IcebreakerEntry {
  category: IcebreakerCategory;
  en: string;
  fr: string;
}

export const ICEBREAKER_LIBRARY: readonly IcebreakerEntry[] = [
  // The twenty questions the product always had.
  { category: 'check_in', en: 'What was the highlight of your week?', fr: 'Quel a été le meilleur moment de votre semaine\u202f?' },
  { category: 'fun', en: 'If you could have any superpower, what would it be?', fr: 'Si vous pouviez avoir un super-pouvoir, lequel choisiriez-vous\u202f?' },
  { category: 'get_to_know', en: 'What is your favorite book/movie of all time?', fr: 'Quel est votre livre ou film préféré de tous les temps\u202f?' },
  { category: 'get_to_know', en: 'What’s one thing you’re learning right now?', fr: 'Qu’êtes-vous en train d’apprendre en ce moment\u202f?' },
  { category: 'fun', en: 'If you could travel anywhere tomorrow, where would you go?', fr: 'Si vous pouviez partir n’importe où demain, où iriez-vous\u202f?' },
  { category: 'get_to_know', en: 'What is your favorite meal to cook or eat?', fr: 'Quel est votre plat préféré, à cuisiner ou à déguster\u202f?' },
  { category: 'get_to_know', en: 'What’s a hobby you’d love to get into?', fr: 'Quel loisir aimeriez-vous commencer\u202f?' },
  { category: 'fun', en: 'Who is your favorite fictional character?', fr: 'Quel est votre personnage de fiction préféré\u202f?' },
  { category: 'deeper', en: 'What’s the best advice you’ve ever received?', fr: 'Quel est le meilleur conseil que vous ayez reçu\u202f?' },
  { category: 'fun', en: 'If you were a vegetable, what would you be?', fr: 'Si vous étiez un légume, lequel seriez-vous\u202f?' },
  { category: 'get_to_know', en: 'What was your first job?', fr: 'Quel a été votre premier emploi\u202f?' },
  { category: 'fun', en: 'Coffee or Tea? And how do you take it?', fr: 'Café ou thé\u202f? Et comment le prenez-vous\u202f?' },
  { category: 'check_in', en: 'What is one thing you are grateful for today?', fr: 'Pour quoi êtes-vous reconnaissant aujourd’hui\u202f?' },
  { category: 'fun', en: 'If you could meet any historical figure, who would it be?', fr: 'Si vous pouviez rencontrer un personnage historique, qui serait-ce\u202f?' },
  { category: 'get_to_know', en: 'What is your favorite season and why?', fr: 'Quelle est votre saison préférée, et pourquoi\u202f?' },
  { category: 'get_to_know', en: 'What was the last thing you binge-watched?', fr: 'Quelle est la dernière série que vous avez dévorée\u202f?' },
  { category: 'get_to_know', en: 'Do you have any pets? Tell us about them.', fr: 'Avez-vous des animaux de compagnie\u202f? Parlez-nous d’eux.' },
  { category: 'fun', en: 'What’s your favorite board game?', fr: 'Quel est votre jeu de société préféré\u202f?' },
  { category: 'fun', en: 'If you could instantly master a skill, what would it be?', fr: 'Si vous pouviez maîtriser instantanément une compétence, laquelle choisiriez-vous\u202f?' },
  { category: 'get_to_know', en: "What is the most adventurous thing you've ever done?", fr: 'Quelle est la chose la plus audacieuse que vous ayez faite\u202f?' },

  // Getting to know each other.
  { category: 'get_to_know', en: 'What’s a place that feels like home to you?', fr: 'Quel lieu vous donne l’impression d’être chez vous\u202f?' },
  { category: 'get_to_know', en: 'What did you want to be when you grew up?', fr: 'Quand vous étiez enfant, que vouliez-vous faire plus tard\u202f?' },
  { category: 'get_to_know', en: 'What’s a small thing that always makes your day better?', fr: 'Quelle petite chose illumine toujours votre journée\u202f?' },
  { category: 'get_to_know', en: 'Which language would you love to speak fluently?', fr: 'Quelle langue aimeriez-vous parler couramment\u202f?' },
  { category: 'get_to_know', en: 'What’s the best concert or show you’ve ever been to?', fr: 'Quel est le meilleur concert ou spectacle que vous ayez vu\u202f?' },

  // Just for fun.
  { category: 'fun', en: 'Which animal would make the best coworker, and why?', fr: 'Quel animal ferait le meilleur collègue, et pourquoi\u202f?' },
  { category: 'fun', en: 'If your week were a movie, what would its title be?', fr: 'Si votre semaine était un film, quel en serait le titre\u202f?' },
  { category: 'fun', en: 'What would you name a boat if you had one?', fr: 'Quel nom donneriez-vous à un bateau si vous en aviez un\u202f?' },
  { category: 'fun', en: 'Pineapple on pizza: yes or no?', fr: 'Ananas sur la pizza\u00a0: oui ou non\u202f?' },
  { category: 'fun', en: 'Which song would play every time you walked into a room?', fr: 'Quelle chanson jouerait chaque fois que vous entrez dans une pièce\u202f?' },
  { category: 'fun', en: 'What’s the most useless talent you have?', fr: 'Quel est votre talent le plus inutile\u202f?' },

  // Team building.
  { category: 'team', en: 'What’s one thing the team doesn’t know about you yet?', fr: 'Que l’équipe ne sait-elle pas encore sur vous\u202f?' },
  { category: 'team', en: 'Who gave you a hand recently, and how?', fr: 'Qui vous a donné un coup de main récemment, et comment\u202f?' },
  { category: 'team', en: 'What strength do you admire in someone on this team?', fr: 'Quelle qualité admirez-vous chez une personne de l’équipe\u202f?' },
  { category: 'team', en: 'If our team were a band, what kind of music would we play?', fr: 'Si notre équipe était un groupe de musique, que jouerions-nous\u202f?' },
  { category: 'team', en: 'What’s been our team’s best moment so far?', fr: 'Quel a été le meilleur moment de l’équipe jusqu’ici\u202f?' },
  { category: 'team', en: 'Which skill could you teach the rest of the team?', fr: 'Quelle compétence pourriez-vous enseigner au reste de l’équipe\u202f?' },
  { category: 'team', en: 'What would our team’s motto be?', fr: 'Quelle serait la devise de notre équipe\u202f?' },
  { category: 'team', en: 'What do you like most about this team?', fr: 'Qu’est-ce qui vous plaît le plus dans cette équipe\u202f?' },
  { category: 'team', en: 'If we had a team mascot, what would it be?', fr: 'Si notre équipe avait une mascotte, quelle serait-elle\u202f?' },
  { category: 'team', en: 'What’s one way we could have more fun together?', fr: 'Comment pourrions-nous nous amuser davantage ensemble\u202f?' },
  { category: 'team', en: 'Who on the team would you take to a desert island?', fr: 'Qui, dans l’équipe, emmèneriez-vous sur une île déserte\u202f?' },
  { category: 'team', en: 'What’s a tradition you’d like our team to start?', fr: 'Quelle tradition aimeriez-vous lancer dans l’équipe\u202f?' },
  { category: 'team', en: 'What do you appreciate most about how we work together?', fr: 'Qu’appréciez-vous le plus dans notre façon de travailler ensemble\u202f?' },
  { category: 'team', en: 'Which emoji best sums up our team?', fr: 'Quel emoji résume le mieux notre équipe\u202f?' },
  { category: 'team', en: 'If our team had a superpower, what would it be?', fr: 'Si notre équipe avait un super-pouvoir, quel serait-il\u202f?' },

  // Quick check-in.
  { category: 'check_in', en: 'In one word, how are you arriving today?', fr: 'En un mot, dans quel état d’esprit arrivez-vous aujourd’hui\u202f?' },
  { category: 'check_in', en: 'If your mood were a weather forecast, what would it be?', fr: 'Si votre humeur était une météo, laquelle serait-ce\u202f?' },
  { category: 'check_in', en: 'On a scale of 1 to 10, how is your energy right now?', fr: 'Sur une échelle de 1 à 10, quel est votre niveau d’énergie\u202f?' },
  { category: 'check_in', en: 'What’s on your mind that you’d like to set aside for now?', fr: 'Qu’avez-vous en tête que vous aimeriez mettre de côté pour l’instant\u202f?' },
  { category: 'check_in', en: 'What made you smile this week?', fr: 'Qu’est-ce qui vous a fait sourire cette semaine\u202f?' },
  { category: 'check_in', en: 'What’s one thing you’re looking forward to this week?', fr: 'Qu’attendez-vous avec impatience cette semaine\u202f?' },
  { category: 'check_in', en: 'Which emoji describes your week so far?', fr: 'Quel emoji décrit votre semaine jusqu’ici\u202f?' },
  { category: 'check_in', en: 'What’s a small win you had recently?', fr: 'Quelle petite victoire avez-vous remportée récemment\u202f?' },
  { category: 'check_in', en: 'What did you have for breakfast today?', fr: 'Qu’avez-vous pris au petit-déjeuner aujourd’hui\u202f?' },
  { category: 'check_in', en: 'What would make today a good day for you?', fr: 'Qu’est-ce qui ferait de cette journée une bonne journée pour vous\u202f?' },
  { category: 'check_in', en: 'Which song is stuck in your head at the moment?', fr: 'Quelle chanson vous trotte dans la tête en ce moment\u202f?' },
  { category: 'check_in', en: 'What’s something that gave you energy recently?', fr: 'Qu’est-ce qui vous a donné de l’énergie récemment\u202f?' },
  { category: 'check_in', en: 'What’s been good since we last met?', fr: 'Quoi de neuf, et de bon, depuis la dernière fois\u202f?' },

  // About work.
  { category: 'work', en: 'What’s one tool you couldn’t work without?', fr: 'Quel outil vous est indispensable au travail\u202f?' },
  { category: 'work', en: 'What’s the best feedback you’ve received at work?', fr: 'Quel est le meilleur retour que vous ayez reçu au travail\u202f?' },
  { category: 'work', en: 'What part of your job do you enjoy the most?', fr: 'Quelle partie de votre travail préférez-vous\u202f?' },
  { category: 'work', en: 'What’s a work habit you’re trying to build?', fr: 'Quelle habitude de travail essayez-vous d’adopter\u202f?' },
  { category: 'work', en: 'What’s the most useful thing you learned this month?', fr: 'Quelle est la chose la plus utile que vous ayez apprise ce mois-ci\u202f?' },
  { category: 'work', en: 'Where do you do your best thinking?', fr: 'Où avez-vous vos meilleures idées\u202f?' },
  { category: 'work', en: 'Which meeting would you happily cancel forever?', fr: 'Quelle réunion supprimeriez-vous volontiers pour toujours\u202f?' },
  { category: 'work', en: 'What’s a mistake that taught you something valuable?', fr: 'Quelle erreur vous a appris quelque chose de précieux\u202f?' },
  { category: 'work', en: 'What would you work on if you had a free week?', fr: 'Sur quoi travailleriez-vous si vous aviez une semaine libre\u202f?' },
  { category: 'work', en: 'How would you sum up your last sprint in three words?', fr: 'Comment résumeriez-vous votre dernier sprint en trois mots\u202f?' },
  { category: 'work', en: 'What’s the best productivity tip you know?', fr: 'Quelle est votre meilleure astuce de productivité\u202f?' },
  { category: 'work', en: 'Which task do you secretly enjoy?', fr: 'Quelle tâche appréciez-vous sans oser l’avouer\u202f?' },
  { category: 'work', en: 'What was your best day at work, and why?', fr: 'Quelle a été votre meilleure journée au travail, et pourquoi\u202f?' },
  { category: 'work', en: 'Who has taught you the most in your career so far?', fr: 'Qui vous a le plus appris dans votre carrière jusqu’ici\u202f?' },

  // Remote teams.
  { category: 'remote', en: 'What does your workspace look like today?', fr: 'À quoi ressemble votre espace de travail aujourd’hui\u202f?' },
  { category: 'remote', en: 'What’s the view from your window right now?', fr: 'Que voyez-vous par votre fenêtre en ce moment\u202f?' },
  { category: 'remote', en: 'Show us one object within arm’s reach and tell us its story.', fr: 'Montrez-nous un objet à portée de main et racontez son histoire.' },
  { category: 'remote', en: 'What’s your best tip for working from home?', fr: 'Quelle est votre meilleure astuce pour le télétravail\u202f?' },
  { category: 'remote', en: 'What’s the weather like where you are?', fr: 'Quel temps fait-il chez vous\u202f?' },
  { category: 'remote', en: 'Who else is in the room with you, pets included?', fr: 'Qui d’autre est dans la pièce avec vous, animaux compris\u202f?' },
  { category: 'remote', en: 'What do you miss most about working in the same place?', fr: 'Qu’est-ce qui vous manque le plus du travail sur place\u202f?' },
  { category: 'remote', en: 'What’s your favorite thing about working remotely?', fr: 'Qu’aimez-vous le plus dans le travail à distance\u202f?' },
  { category: 'remote', en: 'What’s your go-to snack when working from home?', fr: 'Quel est votre en-cas préféré en télétravail\u202f?' },
  { category: 'remote', en: 'What’s the funniest thing that happened to you on a video call?', fr: 'Quelle est la chose la plus drôle qui vous soit arrivée en visio\u202f?' },
  { category: 'remote', en: 'How do you mark the end of your workday at home?', fr: 'Comment marquez-vous la fin de votre journée en télétravail\u202f?' },
  { category: 'remote', en: 'What’s on the wall behind you?', fr: 'Qu’y a-t-il sur le mur derrière vous\u202f?' },
  { category: 'remote', en: 'If you could work from anywhere for a month, where would it be?', fr: 'Si vous pouviez télétravailler d’où vous voulez pendant un mois, où iriez-vous\u202f?' },
  { category: 'remote', en: 'What would make our online meetings better?', fr: 'Qu’est-ce qui rendrait nos réunions en ligne plus agréables\u202f?' },

  // Deeper questions.
  { category: 'deeper', en: 'What’s something you’ve changed your mind about recently?', fr: 'Sur quoi avez-vous changé d’avis récemment\u202f?' },
  { category: 'deeper', en: 'What’s the hardest thing you’ve learned to do?', fr: 'Quelle est la chose la plus difficile que vous ayez appris à faire\u202f?' },
  { category: 'deeper', en: 'Which value guides you the most in your work?', fr: 'Quelle valeur vous guide le plus dans votre travail\u202f?' },
  { category: 'deeper', en: 'What do you wish you had learned earlier?', fr: 'Qu’auriez-vous aimé apprendre plus tôt\u202f?' },
  { category: 'deeper', en: 'What would you do if you knew you could not fail?', fr: 'Que feriez-vous si vous saviez que vous ne pouviez pas échouer\u202f?' },
  { category: 'deeper', en: 'What helps you get through a hard week?', fr: 'Qu’est-ce qui vous aide à traverser une semaine difficile\u202f?' },
  { category: 'deeper', en: 'What would you tell yourself ten years ago?', fr: 'Que diriez-vous à la personne que vous étiez il y a dix ans\u202f?' },
  { category: 'deeper', en: 'When do you feel most like yourself at work?', fr: 'À quel moment vous sentez-vous le plus vous-même au travail\u202f?' },
  { category: 'deeper', en: 'What’s a risk you took that paid off?', fr: 'Quel risque avez-vous pris qui en valait la peine\u202f?' },
  { category: 'deeper', en: 'What does success mean to you?', fr: 'Que signifie la réussite pour vous\u202f?' },
  { category: 'deeper', en: 'What are you still trying to figure out?', fr: 'Sur quoi vous posez-vous encore des questions\u202f?' },
  { category: 'deeper', en: 'Which book or talk changed the way you think?', fr: 'Quel livre ou quelle conférence a changé votre façon de penser\u202f?' },
  { category: 'deeper', en: 'What do you need from the team to do your best work?', fr: 'De quoi avez-vous besoin de l’équipe pour donner le meilleur de vous-même\u202f?' },
];
