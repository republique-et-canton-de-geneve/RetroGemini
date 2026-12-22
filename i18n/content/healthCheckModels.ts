import type { HealthCheckTemplate } from '../../types';
import { SUPPORTED_LANGUAGES } from '../languages';
import type { Language } from '../languages';

/**
 * The health check models of the content library, in both languages
 * (docs/agents/content-library.md).
 *
 * Like the default model (`team_health_en` / `team_health_fr` in
 * services/dataService.ts), a model is **content**: its dimensions are copied
 * onto the health check when the facilitator starts one, and every participant
 * reads them in the language of the model, never in their own interface
 * language. Each model is declared once with both languages side by side, so a
 * dimension cannot be translated and forgotten, and it is published as one
 * built-in template per language: `<model>_en` and `<model>_fr`, sharing their
 * dimension ids. `utils/healthCheckModelLanguages.js` holds the language of
 * each published template for what the server writes from them.
 *
 * Where a model echoes a published framework (Scrum's values, the research on
 * psychological safety and on effective teams, the DevOps measures, the agile
 * principles), its dimension names and descriptions are written here, in plain
 * words, not quoted from it.
 */

interface DimensionWords {
  name: string;
  good: string;
  bad: string;
}

type DimensionDefinition = { id: string } & Record<Language, DimensionWords>;

interface ModelDefinition {
  id: string;
  words: Record<Language, { name: string; description: string }>;
  dimensions: readonly DimensionDefinition[];
}

const MODELS: readonly ModelDefinition[] = [
  {
    id: 'team_pulse',
    words: {
      en: { name: 'Team Pulse', description: 'Ten quick signals on how the team delivers and how it feels.' },
      fr: { name: "Pouls de l'équipe", description: "Dix signaux rapides sur la façon dont l'équipe livre et se sent." },
    },
    dimensions: [
      {
        id: 'releasing',
        en: { name: 'Releasing', good: "Getting our work into users' hands is simple, safe and mostly automated.", bad: 'Every release is a risky, manual ordeal that we put off as long as we can.' },
        fr: { name: 'Mise en production', good: 'Mettre notre travail entre les mains des utilisateurs est simple, sûr et en grande partie automatisé.', bad: 'Chaque mise en production est une épreuve manuelle et risquée, que nous repoussons autant que possible.' },
      },
      {
        id: 'code_health',
        en: { name: 'Code Health', good: 'Our code is clean, tested and pleasant to change.', bad: 'Our code is fragile and full of shortcuts. Every change breaks something else.' },
        fr: { name: 'Santé du code', good: 'Notre code est propre, testé et agréable à faire évoluer.', bad: 'Notre code est fragile et plein de raccourcis. Chaque modification casse autre chose.' },
      },
      {
        id: 'value',
        en: { name: 'Delivering Value', good: 'What we deliver makes a real difference to the people who use it.', bad: 'We ship things nobody asked for, or that nobody ends up using.' },
        fr: { name: 'Apporter de la valeur', good: "Ce que nous livrons change vraiment les choses pour celles et ceux qui l'utilisent.", bad: "Nous livrons des choses que personne n'a demandées, ou que personne n'utilise." },
      },
      {
        id: 'pace',
        en: { name: 'Pace', good: 'We move quickly from idea to result, with little waiting.', bad: 'Waiting, hand-offs and blockers slow us down all the time.' },
        fr: { name: 'Rythme', good: "Nous passons vite de l'idée au résultat, sans longues attentes.", bad: 'Les attentes, les transferts et les blocages nous ralentissent sans cesse.' },
      },
      {
        id: 'mission',
        en: { name: 'Clear Mission', good: 'We know why we exist and where we are heading, and we care about it.', bad: "We don't know what we are aiming for, or we don't believe in it." },
        fr: { name: 'Mission claire', good: 'Nous savons pourquoi nous existons et où nous allons, et cela nous tient à cœur.', bad: "Nous ne savons pas ce que nous visons, ou nous n'y croyons pas." },
      },
      {
        id: 'enjoyment',
        en: { name: 'Enjoyment', good: 'We like coming to work and we enjoy working together.', bad: 'Work feels like a chore and the mood in the team is flat.' },
        fr: { name: 'Plaisir', good: 'Nous aimons venir travailler et nous apprécions de travailler ensemble.', bad: "Le travail ressemble à une corvée et l'ambiance de l'équipe est morne." },
      },
      {
        id: 'growing',
        en: { name: 'Growing Skills', good: 'We keep learning new things and have room to experiment.', bad: 'We never have time to learn and keep doing things the same old way.' },
        fr: { name: 'Progresser', good: 'Nous apprenons sans cesse et avons de la place pour expérimenter.', bad: "Nous n'avons jamais le temps d'apprendre et faisons toujours les choses de la même façon." },
      },
      {
        id: 'support',
        en: { name: 'Getting Support', good: 'When something blocks us, help is easy to find and quick to arrive.', bad: 'When we ask for help, nobody has time and we have to manage on our own.' },
        fr: { name: 'Soutien', good: "Quand quelque chose nous bloque, l'aide est facile à trouver et arrive vite.", bad: "Quand nous demandons de l'aide, personne n'a le temps et nous devons nous débrouiller." },
      },
      {
        id: 'ownership',
        en: { name: 'Owning Decisions', good: 'We decide how we work and what we build, and we stand by it.', bad: 'Decisions are made elsewhere and we simply carry them out.' },
        fr: { name: 'Maîtrise des décisions', good: "Nous décidons de notre façon de travailler et de ce que nous construisons, et nous l'assumons.", bad: 'Les décisions sont prises ailleurs et nous ne faisons que les exécuter.' },
      },
      {
        id: 'ways_of_working',
        en: { name: 'Ways of Working', good: 'Our process helps us, and we adapt it when it stops helping.', bad: 'Our process gets in the way and nobody feels free to change it.' },
        fr: { name: 'Façons de travailler', good: "Notre façon de travailler nous aide, et nous l'adaptons quand ce n'est plus le cas.", bad: 'Notre façon de travailler nous gêne et personne ne se sent libre de la changer.' },
      },
    ],
  },
  {
    id: 'scrum_values',
    words: {
      en: { name: 'Scrum Values', description: 'How the team lives the five values of Scrum day to day.' },
      fr: { name: 'Valeurs Scrum', description: "Comment l'équipe vit au quotidien les cinq valeurs de Scrum." },
    },
    dimensions: [
      {
        id: 'commitment',
        en: { name: 'Commitment to Our Goals', good: 'We commit to the goals we set together and do our best to reach them.', bad: 'Goals are set for us, and nobody feels bound by them.' },
        fr: { name: 'Engagement envers nos objectifs', good: 'Nous nous engageons sur les objectifs fixés ensemble et faisons de notre mieux pour les atteindre.', bad: "Les objectifs nous sont imposés et personne ne s'y sent tenu." },
      },
      {
        id: 'courage',
        en: { name: 'Courage to Speak and Act', good: 'We raise hard problems, say no when we must and take on difficult work.', bad: 'We avoid uncomfortable topics and keep quiet about problems.' },
        fr: { name: "Courage de dire et d'agir", good: 'Nous soulevons les problèmes difficiles, savons dire non et osons nous attaquer au travail ardu.', bad: 'Nous évitons les sujets qui fâchent et taisons les problèmes.' },
      },
      {
        id: 'focus',
        en: { name: 'Focus on the Sprint', good: 'We concentrate on the sprint goal and finish what we start.', bad: 'We juggle too many things at once and little gets finished.' },
        fr: { name: 'Concentration sur le sprint', good: "Nous nous concentrons sur l'objectif du sprint et terminons ce que nous commençons.", bad: 'Nous jonglons avec trop de sujets à la fois et peu de choses aboutissent.' },
      },
      {
        id: 'openness',
        en: { name: 'Openness About Our Work', good: 'Progress, problems and doubts are visible to everyone, stakeholders included.', bad: 'We hide bad news and only show our work once it looks good.' },
        fr: { name: 'Ouverture sur notre travail', good: "L'avancement, les problèmes et les doutes sont visibles de tous, parties prenantes comprises.", bad: "Nous cachons les mauvaises nouvelles et ne montrons notre travail qu'une fois présentable." },
      },
      {
        id: 'respect',
        en: { name: 'Respect for Each Other', good: "We trust each other's skills and intentions, and treat everyone as a capable professional.", bad: "Opinions are brushed aside and some people's work counts for less than others'." },
        fr: { name: 'Respect mutuel', good: 'Nous faisons confiance aux compétences et aux intentions de chacun, et nous nous traitons en professionnels compétents.', bad: 'Des avis sont balayés et le travail de certains compte moins que celui des autres.' },
      },
    ],
  },
  {
    id: 'psych_safety',
    words: {
      en: { name: 'Psychological Safety', description: 'Whether people feel free to speak up, try things and make mistakes.' },
      fr: { name: 'Sécurité psychologique', description: "Se sentir libre de prendre la parole, d'essayer et de se tromper." },
    },
    dimensions: [
      {
        id: 'speaking_up',
        en: { name: 'Speaking Up', good: 'I can share an idea or a concern without worrying about how it will land.', bad: 'I hold back ideas and concerns because speaking up feels risky.' },
        fr: { name: 'Prendre la parole', good: 'Je peux partager une idée ou une inquiétude sans craindre la réaction des autres.', bad: 'Je garde mes idées et mes inquiétudes pour moi, car prendre la parole me semble risqué.' },
      },
      {
        id: 'mistakes',
        en: { name: 'Admitting Mistakes', good: 'When something goes wrong, we look for what to learn, not for someone to blame.', bad: 'Mistakes are hidden, because whoever makes one pays for it.' },
        fr: { name: 'Reconnaître ses erreurs', good: "Quand quelque chose tourne mal, nous cherchons ce qu'il faut en apprendre, pas un coupable.", bad: "Les erreurs sont cachées, car la personne qui en commet une le paie." },
      },
      {
        id: 'asking_help',
        en: { name: 'Asking for Help', good: 'Asking a question or for a hand is normal, and nobody looks down on it.', bad: 'Asking for help feels like admitting I am not good enough.' },
        fr: { name: "Demander de l'aide", good: 'Poser une question ou demander un coup de main est normal, et personne ne le regarde de haut.', bad: "Demander de l'aide revient à avouer que je ne suis pas à la hauteur." },
      },
      {
        id: 'trying',
        en: { name: 'Trying New Things', good: 'We can try a new approach, even if it might not work.', bad: 'We stick to what is safe, because a failed attempt would be held against us.' },
        fr: { name: 'Essayer du nouveau', good: 'Nous pouvons tenter une nouvelle approche, même si elle risque de ne pas marcher.', bad: 'Nous nous en tenons à ce qui est sûr, car un essai raté nous serait reproché.' },
      },
      {
        id: 'differences',
        en: { name: 'Valuing Differences', good: 'Different backgrounds, skills and points of view are welcome and put to use.', bad: 'People who think differently are seen as difficult and pushed aside.' },
        fr: { name: 'Valoriser les différences', good: 'Les parcours, les compétences et les points de vue différents sont les bienvenus et mis à profit.', bad: 'Les personnes qui pensent autrement sont jugées difficiles et mises de côté.' },
      },
      {
        id: 'disagreeing',
        en: { name: 'Disagreeing Openly', good: "We can challenge each other's ideas, the most senior person's included, and stay on good terms.", bad: 'Disagreement is avoided, or it turns personal.' },
        fr: { name: 'Exprimer un désaccord', good: 'Nous pouvons remettre en question les idées des autres, y compris celles des plus expérimentés, et rester en bons termes.', bad: 'Les désaccords sont évités, ou ils deviennent personnels.' },
      },
      {
        id: 'belonging',
        en: { name: 'Belonging', good: 'I have my place in this team and can be myself in it.', bad: 'I feel like an outsider who has to watch what I say.' },
        fr: { name: 'Appartenance', good: "J'ai ma place dans cette équipe et je peux y être moi-même.", bad: "J'ai l'impression d'être à l'écart et de devoir surveiller ce que je dis." },
      },
    ],
  },
  {
    id: 'team_effectiveness',
    words: {
      en: { name: 'Team Effectiveness', description: 'Five conditions that help a team work well together.' },
      fr: { name: "Efficacité de l'équipe", description: 'Cinq conditions qui aident une équipe à bien travailler ensemble.' },
    },
    dimensions: [
      {
        id: 'safety',
        en: { name: 'Feeling Safe Together', good: 'We can take risks in front of each other without feeling awkward or embarrassed.', bad: 'People protect themselves first and stay guarded in front of the team.' },
        fr: { name: 'Se sentir en sécurité ensemble', good: 'Nous pouvons prendre des risques les uns devant les autres, sans malaise ni gêne.', bad: "Chacun se protège d'abord et reste sur ses gardes devant l'équipe." },
      },
      {
        id: 'dependability',
        en: { name: 'Reliability', good: 'We can count on each other to do quality work on time.', bad: 'Work slips or comes back half done, and we end up checking each other.' },
        fr: { name: 'Fiabilité', good: 'Nous pouvons compter les uns sur les autres pour un travail de qualité, livré à temps.', bad: 'Le travail prend du retard ou revient à moitié fait, et nous finissons par tout revérifier.' },
      },
      {
        id: 'clarity',
        en: { name: 'Clear Roles and Goals', good: 'Everyone knows what is expected of them, how to get there and how their work fits in.', bad: 'Roles overlap, goals are vague and priorities change without explanation.' },
        fr: { name: 'Rôles et objectifs clairs', good: "Chacun sait ce qu'on attend de lui, comment y parvenir et où s'inscrit son travail.", bad: 'Les rôles se chevauchent, les objectifs sont flous et les priorités changent sans explication.' },
      },
      {
        id: 'meaning',
        en: { name: 'Meaningful Work', good: 'The work matters to each of us personally.', bad: 'We do the work because we have to, not because it means anything to us.' },
        fr: { name: 'Un travail qui a du sens', good: 'Le travail compte pour chacun de nous, personnellement.', bad: "Nous faisons le travail parce qu'il le faut, pas parce qu'il a du sens pour nous." },
      },
      {
        id: 'impact',
        en: { name: 'Visible Impact', good: 'We can see how our work makes a difference to the organization and its users.', bad: 'We never find out whether our work changed anything.' },
        fr: { name: 'Impact visible', good: "Nous voyons en quoi notre travail compte pour l'organisation et ses utilisateurs.", bad: 'Nous ne savons jamais si notre travail a changé quoi que ce soit.' },
      },
    ],
  },
  {
    id: 'devops',
    words: {
      en: { name: 'DevOps Practices', description: 'How often and how safely the team gets changes to production.' },
      fr: { name: 'Pratiques DevOps', description: "À quel rythme et avec quelle sérénité l'équipe met ses changements en production." },
    },
    dimensions: [
      {
        id: 'release_frequency',
        en: { name: 'Release Frequency', good: 'We can release whenever the work is ready, several times a week or more.', bad: 'Releases are rare, in big batches, on a fixed calendar.' },
        fr: { name: 'Fréquence des livraisons', good: 'Nous pouvons livrer dès que le travail est prêt, plusieurs fois par semaine ou plus.', bad: 'Les livraisons sont rares, par gros lots, à dates fixes.' },
      },
      {
        id: 'lead_time',
        en: { name: 'Idea to Production', good: 'A small change reaches production within a day or two.', bad: 'Even a small change takes weeks to reach production.' },
        fr: { name: "De l'idée à la production", good: 'Une petite modification arrive en production en un jour ou deux.', bad: 'Même une petite modification met des semaines à arriver en production.' },
      },
      {
        id: 'change_safety',
        en: { name: 'Safe Changes', good: 'Our releases rarely break anything for our users.', bad: 'Releases often cause incidents, rollbacks or urgent fixes.' },
        fr: { name: 'Changements sans casse', good: 'Nos livraisons cassent rarement quoi que ce soit pour nos utilisateurs.', bad: 'Les livraisons provoquent souvent des incidents, des retours en arrière ou des correctifs urgents.' },
      },
      {
        id: 'recovery',
        en: { name: 'Recovering Quickly', good: 'When something breaks, we notice fast and restore service within the hour.', bad: 'Outages drag on, and finding the cause is a long hunt.' },
        fr: { name: 'Rétablissement rapide', good: "Quand quelque chose casse, nous le voyons vite et rétablissons le service en moins d'une heure.", bad: "Les pannes s'éternisent et trouver la cause est un long jeu de piste." },
      },
      {
        id: 'test_automation',
        en: { name: 'Automated Tests', good: 'Automated tests tell us a change works before it ships.', bad: 'Testing is mostly manual and slow, and skipped when we are in a hurry.' },
        fr: { name: 'Tests automatisés', good: "Les tests automatisés nous disent qu'une modification fonctionne avant sa livraison.", bad: 'Les tests sont surtout manuels et lents, et sautés quand nous sommes pressés.' },
      },
      {
        id: 'integration',
        en: { name: 'Continuous Integration', good: 'Everyone merges small changes often, and the build flags a problem within minutes.', bad: 'Branches live for weeks and merging them is painful.' },
        fr: { name: 'Intégration continue', good: 'Chacun intègre souvent de petites modifications, et la chaîne de build signale un problème en quelques minutes.', bad: 'Les branches vivent des semaines et les fusionner est pénible.' },
      },
      {
        id: 'monitoring',
        en: { name: 'Monitoring', good: 'We see how our systems behave in production and hear about problems before users do.', bad: 'Users are the first to tell us something is broken.' },
        fr: { name: 'Supervision', good: 'Nous voyons comment nos systèmes se comportent en production et repérons les problèmes avant les utilisateurs.', bad: 'Ce sont les utilisateurs qui nous apprennent que quelque chose ne marche plus.' },
      },
      {
        id: 'shared_ownership',
        en: { name: 'Shared Ownership', good: 'Building and running the software is one shared job, with no wall in between.', bad: 'Development hands work over the wall, and operations deals with the fallout.' },
        fr: { name: 'Responsabilité partagée', good: "Construire et exploiter le logiciel est l'affaire de toute l'équipe, sans cloison entre les deux.", bad: "Le développement livre par-dessus le mur et l'exploitation gère les dégâts." },
      },
    ],
  },
  {
    id: 'remote_hybrid',
    words: {
      en: { name: 'Remote and Hybrid Work', description: 'Working well together, wherever each of us works from.' },
      fr: { name: 'Travail à distance et hybride', description: "Bien travailler ensemble, d'où que chacun travaille." },
    },
    dimensions: [
      {
        id: 'connection',
        en: { name: 'Staying Connected', good: 'I feel close to my teammates, wherever each of us works from.', bad: 'Isolation weighs on me and I only see my teammates in meetings.' },
        fr: { name: 'Rester en lien', good: 'Je me sens proche de mes collègues, où que chacun travaille.', bad: "L'isolement me pèse et je ne vois mes collègues qu'en réunion." },
      },
      {
        id: 'equal_voice',
        en: { name: 'Equal Voice', good: 'People joining remotely take part as fully as those in the room.', bad: 'Decisions happen in the room or in the corridor, and remote people find out later.' },
        fr: { name: 'Même voix pour tous', good: 'Les personnes à distance participent autant que celles présentes dans la salle.', bad: "Les décisions se prennent dans la salle ou au détour d'un couloir, et les personnes à distance l'apprennent après coup." },
      },
      {
        id: 'meetings',
        en: { name: 'Meetings That Work', good: 'Our online meetings are focused, well run and no longer than needed.', bad: 'We spend the day in video calls that could have been a message.' },
        fr: { name: 'Des réunions utiles', good: 'Nos réunions en ligne sont ciblées, bien menées et pas plus longues que nécessaire.', bad: 'Nous passons la journée en visioconférence pour des sujets qui tiendraient dans un message.' },
      },
      {
        id: 'written',
        en: { name: 'Written Communication', good: 'Important information is written down and easy to find, so nobody has to be online at the right moment.', bad: "Knowledge lives in people's heads and in calls nobody wrote up." },
        fr: { name: 'Communication écrite', good: "Les informations importantes sont écrites et faciles à retrouver, sans qu'il faille être en ligne au bon moment.", bad: "Le savoir reste dans les têtes et dans des appels dont personne n'a gardé de trace." },
      },
      {
        id: 'tools',
        en: { name: 'Tools and Setup', good: 'Our tools and equipment let us work together smoothly.', bad: 'Poor connections, missing equipment or clumsy tools get in the way every day.' },
        fr: { name: 'Outils et équipement', good: 'Nos outils et notre équipement nous permettent de travailler ensemble sans accroc.', bad: 'Connexions médiocres, matériel manquant ou outils malcommodes nous gênent chaque jour.' },
      },
      {
        id: 'boundaries',
        en: { name: 'Respecting Boundaries', good: 'We respect working hours and time zones, and nobody expects an instant reply.', bad: 'Messages arrive at all hours and I feel I must always be available.' },
        fr: { name: 'Des limites respectées', good: "Nous respectons les horaires et les fuseaux de chacun, et personne n'attend de réponse immédiate.", bad: "Les messages arrivent à toute heure et j'ai l'impression de devoir être toujours disponible." },
      },
      {
        id: 'team_spirit',
        en: { name: 'Team Spirit', good: 'We take time for informal moments and know each other beyond work.', bad: 'We only ever talk about tasks, and some teammates are strangers to me.' },
        fr: { name: "Esprit d'équipe", good: 'Nous prenons le temps de moments informels et nous connaissons au-delà du travail.', bad: 'Nous ne parlons que des tâches, et certains collègues me sont étrangers.' },
      },
    ],
  },
  {
    id: 'wellbeing',
    words: {
      en: { name: 'Wellbeing and Workload', description: 'Workload, pace, stress and balance, as each person lives them.' },
      fr: { name: 'Bien-être et charge de travail', description: 'Charge, rythme, stress et équilibre, tels que chacun les vit.' },
    },
    dimensions: [
      {
        id: 'workload',
        en: { name: 'Workload', good: 'The amount of work I have is realistic for the time I have.', bad: 'I have far more work than I can do well, and it keeps piling up.' },
        fr: { name: 'Charge de travail', good: 'La quantité de travail est réaliste pour le temps dont je dispose.', bad: "J'ai bien plus de travail que je ne peux en faire correctement, et il s'accumule." },
      },
      {
        id: 'pace',
        en: { name: 'Sustainable Pace', good: 'We could keep up this pace for months without wearing ourselves out.', bad: 'We rush from one deadline to the next, and overtime is the norm.' },
        fr: { name: 'Rythme soutenable', good: 'Nous pourrions tenir ce rythme pendant des mois sans nous épuiser.', bad: "Nous courons d'une échéance à l'autre, et les heures supplémentaires sont la norme." },
      },
      {
        id: 'stress',
        en: { name: 'Stress', good: 'Pressure comes in short bursts and I have what I need to handle it.', bad: 'Stress is constant and affects my sleep, my health or my mood.' },
        fr: { name: 'Stress', good: "La pression arrive par vagues courtes et j'ai ce qu'il faut pour y faire face.", bad: 'Le stress est permanent et pèse sur mon sommeil, ma santé ou mon humeur.' },
      },
      {
        id: 'focus_time',
        en: { name: 'Time to Focus', good: 'I get long stretches of uninterrupted time for deep work.', bad: 'Constant interruptions and switching between topics leave me no time to think.' },
        fr: { name: 'Temps de concentration', good: "J'ai de longues plages sans interruption pour me concentrer.", bad: 'Les interruptions et les changements de sujet incessants ne me laissent pas le temps de réfléchir.' },
      },
      {
        id: 'balance',
        en: { name: 'Work-Life Balance', good: 'Work leaves me time and energy for my life outside it.', bad: 'Work spills into my evenings and weekends, and my private life suffers.' },
        fr: { name: 'Équilibre de vie', good: "Le travail me laisse du temps et de l'énergie pour ma vie en dehors.", bad: 'Le travail déborde sur mes soirées et mes week-ends, et ma vie privée en pâtit.' },
      },
      {
        id: 'recognition',
        en: { name: 'Feeling Valued', good: 'My effort is noticed and appreciated.', bad: 'My work goes unnoticed unless something goes wrong.' },
        fr: { name: 'Reconnaissance', good: 'Mes efforts sont remarqués et appréciés.', bad: 'Mon travail passe inaperçu, sauf quand quelque chose ne va pas.' },
      },
      {
        id: 'energy',
        en: { name: 'Energy', good: 'At the end of the week I am tired, but satisfied.', bad: 'At the end of the week I am drained and already dreading the next one.' },
        fr: { name: 'Énergie', good: 'En fin de semaine, la fatigue est là, mais la satisfaction aussi.', bad: 'En fin de semaine, je suis à bout et je redoute déjà la suivante.' },
      },
    ],
  },
  {
    id: 'agile_principles',
    words: {
      en: { name: 'Agile Principles', description: 'How closely day-to-day work follows the principles of agile development.' },
      fr: { name: 'Principes agiles', description: 'À quel point le travail au quotidien suit les principes du développement agile.' },
    },
    dimensions: [
      {
        id: 'early_delivery',
        en: { name: 'Delivering Early and Often', good: 'We put working increments in front of users regularly, every few weeks at most.', bad: 'Users wait months before seeing anything they can use.' },
        fr: { name: 'Livrer tôt et souvent', good: 'Nous mettons régulièrement des incréments utilisables entre les mains des utilisateurs, au plus toutes les quelques semaines.', bad: "Les utilisateurs attendent des mois avant de voir quelque chose d'utilisable." },
      },
      {
        id: 'change',
        en: { name: 'Welcoming Change', good: 'New information that changes our plans is welcome, even late.', bad: 'Changes are resisted because they upset the plan.' },
        fr: { name: 'Accueillir le changement', good: 'Une information nouvelle qui bouscule nos plans est la bienvenue, même tardive.', bad: "Les changements sont combattus parce qu'ils dérangent le plan." },
      },
      {
        id: 'collaboration',
        en: { name: 'Working with the Business', good: 'We work side by side with the people who know the business, every day if needed.', bad: 'We only hear from the business through documents and the odd meeting.' },
        fr: { name: 'Travailler avec le métier', good: 'Nous travaillons côte à côte avec celles et ceux qui connaissent le métier, chaque jour si besoin.', bad: "Nous n'avons des nouvelles du métier qu'à travers des documents et de rares réunions." },
      },
      {
        id: 'trust',
        en: { name: 'Trust and Motivation', good: 'We get the environment and support we need, and are trusted to get the job done.', bad: 'We are micromanaged and must justify every step.' },
        fr: { name: 'Confiance et motivation', good: "Nous avons l'environnement et le soutien nécessaires, et l'on nous fait confiance pour faire le travail.", bad: 'On nous surveille de près et nous devons justifier chaque étape.' },
      },
      {
        id: 'working_product',
        en: { name: 'Progress We Can Use', good: 'We measure progress by what works, not by documents or percentages.', bad: 'Reports say we are almost done, but nothing works yet.' },
        fr: { name: 'Un avancement concret', good: "Nous mesurons l'avancement à ce qui fonctionne, pas aux documents ni aux pourcentages.", bad: 'Les rapports annoncent que tout est presque fini, mais rien ne fonctionne encore.' },
      },
      {
        id: 'excellence',
        en: { name: 'Technical Excellence', good: 'Good design and careful work keep the product easy to change.', bad: 'We cut corners and pay for it with every new feature.' },
        fr: { name: 'Excellence technique', good: 'Une bonne conception et un travail soigné gardent le produit facile à faire évoluer.', bad: 'Nous prenons des raccourcis et le payons à chaque nouvelle fonctionnalité.' },
      },
      {
        id: 'simplicity',
        en: { name: 'Simplicity', good: 'We look for the simplest thing that works and leave out what is not needed.', bad: 'We build for every possible future and drown in complexity.' },
        fr: { name: 'Simplicité', good: 'Nous cherchons la solution la plus simple qui fonctionne et laissons de côté le superflu.', bad: 'Nous construisons pour tous les futurs possibles et nous noyons dans la complexité.' },
      },
      {
        id: 'reflection',
        en: { name: 'Reflecting and Adjusting', good: 'We regularly stop to look at how we work, and we actually change it.', bad: 'The same problems keep coming back because we never take time to reflect.' },
        fr: { name: "Prendre du recul et s'ajuster", good: "Nous prenons régulièrement le temps d'examiner notre façon de travailler, et nous la changeons vraiment.", bad: "Les mêmes problèmes reviennent sans cesse, faute de prendre le temps d'y réfléchir." },
      },
    ],
  },
];

/**
 * Every model of the library as built-in templates, one per language, in the
 * order the New Health Check dialog lists them. Fresh objects: a session copies
 * its template's dimensions, and nothing may mutate the catalogue through them.
 */
export const HEALTH_CHECK_LIBRARY_MODELS: HealthCheckTemplate[] = MODELS.flatMap(model =>
  SUPPORTED_LANGUAGES.map((language): HealthCheckTemplate => ({
    id: `${model.id}_${language}`,
    name: model.words[language].name,
    isDefault: true,
    dimensions: model.dimensions.map(dimension => ({
      id: dimension.id,
      name: dimension[language].name,
      goodDescription: dimension[language].good,
      badDescription: dimension[language].bad,
    })),
  }))
);

// The default model's two templates are declared in services/dataService.ts,
// as they always were; their descriptions live here with the others'.
const DESCRIPTIONS: Record<string, string> = {
  team_health_en: 'Eleven dimensions of how each person lives their work and their team.',
  team_health_fr: "Onze dimensions sur la façon dont chacun vit son travail et son équipe.",
  ...Object.fromEntries(
    MODELS.flatMap(model => SUPPORTED_LANGUAGES.map(language => [`${model.id}_${language}`, model.words[language].description]))
  ),
};

/**
 * One sentence on what a built-in model looks at, in the model's language;
 * `null` for a team's own model, which has none.
 */
export const getHealthCheckModelDescription = (templateId: string): string | null =>
  Object.prototype.hasOwnProperty.call(DESCRIPTIONS, templateId) ? DESCRIPTIONS[templateId] : null;
