import type en from '../en/insights';

// French messages for the "insights" namespace. The type makes a missing or extra
// key a compile error, and i18nDictionaries.test.ts checks the placeholders.
//
// Vocabulary: the tab is « Tendances » and its trends section « Évolution », so
// the two never read the same; an action is « clôturée » and a board
// « tableau ouvert », as on the rest of the dashboard.
const insights: Record<keyof typeof en, string> = {
  'insights.tab': 'Tendances',
  'insights.title': "Tendances de l'équipe",
  'insights.range.since': 'Depuis {month}',
  'insights.range.all': "Depuis la première session de l'équipe",
  'insights.period.label': 'Période',
  'insights.period.3m': '3 mois',
  'insights.period.6m': '6 mois',
  'insights.period.12m': '12 mois',
  'insights.period.all': 'Depuis le début',
  'insights.empty.team':
    "Pas encore de tendances. Dès que l'équipe aura tenu une rétrospective ou un bilan de santé, ses chiffres et leur évolution apparaîtront ici.",
  'insights.empty.period': 'Rien sur cette période. Choisissez une période plus longue pour voir les sessions précédentes.',

  'insights.figures.sessionsTitle': 'Sessions',
  'insights.figures.actionsTitle': 'Actions',
  'insights.figure.noValue': '–',
  'insights.figure.none': 'Pas assez de données',
  'insights.figure.retrospectives': 'Rétrospectives tenues',
  'insights.figure.healthChecks': 'Bilans de santé tenus',
  'insights.figure.inProgress': '{count} en cours',
  'insights.figure.openBoards_one': 'Et {count} tableau ouvert, compté à part',
  'insights.figure.openBoards_other': 'Et {count} tableaux ouverts, comptés à part',
  'insights.figure.participants': 'Participants par session',
  'insights.figure.acrossSessions_one': 'Sur {count} session',
  'insights.figure.acrossSessions_other': 'Sur {count} sessions',
  'insights.figure.cards': 'Cartes par rétrospective',
  'insights.figure.acrossRetrospectives_one': 'Sur {count} rétrospective',
  'insights.figure.acrossRetrospectives_other': 'Sur {count} rétrospectives',
  'insights.figure.created': 'Actions créées',
  'insights.figure.undated_one': "{count} action sans date n'est comptée que dans «\u00a0Depuis le début\u00a0»",
  'insights.figure.undated_other': '{count} actions sans date ne sont comptées que dans «\u00a0Depuis le début\u00a0»',
  'insights.figure.closed': 'Actions clôturées',
  'insights.figure.stillOpen_one': '{count} encore ouverte',
  'insights.figure.stillOpen_other': '{count} encore ouvertes',
  'insights.figure.share': 'Part clôturée',
  'insights.figure.shareDetail_one': '{closed} sur {count} action créée',
  'insights.figure.shareDetail_other': '{closed} sur {count} actions créées',
  'insights.figure.median': 'Délai médian de clôture',
  'insights.figure.days_one': '{days} jour',
  'insights.figure.days_other': '{days} jours',
  'insights.figure.medianCount_one': 'Sur {count} action clôturée portant ses deux dates',
  'insights.figure.medianCount_other': 'Sur {count} actions clôturées portant leurs deux dates',
  'insights.figure.medianLeftOut_one': '{count} action clôturée écartée faute de date',
  'insights.figure.medianLeftOut_other': '{count} actions clôturées écartées faute de date',
  'insights.figure.stale': 'Ouvertes depuis plus de 30 jours',
  'insights.figure.staleDetail_one': "Sur {count} ouverte aujourd'hui, quelle que soit la période",
  'insights.figure.staleDetail_other': "Sur {count} ouvertes aujourd'hui, quelle que soit la période",

  'insights.trends.title': 'Évolution',
  'insights.chart.aria': '{title}, graphique',
  'insights.chart.showTable': 'Afficher sous forme de tableau',
  'insights.chart.hideTable': 'Masquer le tableau',
  'insights.chart.legend': 'Légende',
  'insights.chart.single': "Un seul point pour l'instant\u00a0: une tendance en demande au moins deux.",
  'insights.chart.point': '{name}, {date}\u00a0: {value}',
  'insights.chart.month': '{month}. Créées\u00a0: {created}. Clôturées\u00a0: {closed}.',

  'insights.chart.roti.title': 'ROTI par session',
  'insights.chart.roti.scale': "Retour sur le temps investi, sur 5, là où la session l'a dévoilé ou est terminée",
  'insights.chart.roti.summary_one': 'Moyenne de {average} sur 5 pour {count} session',
  'insights.chart.roti.summary_other': 'Moyenne de {average} sur 5 pour {count} sessions',
  'insights.chart.roti.empty': "Aucune session de cette période n'affiche encore son ROTI.",

  'insights.chart.mood.title': "Météo de l'humeur par rétrospective",
  'insights.chart.mood.scale':
    "Humeur moyenne en début de session, sur 5, là où la rétrospective l'a dévoilée ou est terminée",
  'insights.chart.mood.summary_one': 'Moyenne de {average} sur 5 pour {count} rétrospective',
  'insights.chart.mood.summary_other': 'Moyenne de {average} sur 5 pour {count} rétrospectives',
  'insights.chart.mood.empty': "Aucune rétrospective de cette période n'affiche encore sa météo de l'humeur.",

  'insights.chart.participants.title': 'Participants par session',
  'insights.chart.participants.scale':
    'Toutes les personnes qui ont rejoint la session, noté, voté ou écrit une carte, hors tableaux ouverts',
  'insights.chart.participants.summary_one': 'Moyenne de {average} par session pour {count} session',
  'insights.chart.participants.summary_other': 'Moyenne de {average} par session pour {count} sessions',
  'insights.chart.participants.empty': "Personne n'a encore participé à une session de cette période.",

  'insights.chart.actions.title': 'Actions créées et clôturées par mois',
  'insights.chart.actions.scale': 'Chaque action compte dans le mois de sa création et dans celui de sa clôture',
  'insights.chart.actions.summary': 'Créées\u00a0: {created}. Clôturées\u00a0: {closed}.',
  'insights.chart.actions.empty': "Aucune action n'a été créée ni clôturée sur cette période.",
  'insights.chart.actions.withoutDate_one':
    "{count} action a été clôturée avant l'enregistrement des dates de clôture\u00a0: sa clôture n'apparaît pas dans ce graphique.",
  'insights.chart.actions.withoutDate_other':
    "{count} actions ont été clôturées avant l'enregistrement des dates de clôture\u00a0: leur clôture n'apparaît pas dans ce graphique.",

  'insights.chart.impact.title': 'Impact des actions clôturées par rétrospective',
  'insights.chart.impact.scale': "Impact moyen que l'équipe a donné aux actions de chaque rétrospective, sur 3",
  'insights.chart.impact.summary_one': 'Moyenne de {average} sur 3 pour {count} rétrospective',
  'insights.chart.impact.summary_other': 'Moyenne de {average} sur 3 pour {count} rétrospectives',
  'insights.chart.impact.empty': "Aucune action des rétrospectives de cette période n'a encore été évaluée.",

  'insights.series.retro': 'Rétrospectives',
  'insights.series.healthCheck': 'Bilans de santé',
  'insights.series.created': 'Créées',
  'insights.series.closed': 'Clôturées',

  'insights.table.session': 'Session',
  'insights.table.date': 'Date',
  'insights.table.type': 'Type',
  'insights.table.retro': 'Rétrospective',
  'insights.table.healthCheck': 'Bilan de santé',
  'insights.table.roti': 'ROTI (sur 5)',
  'insights.table.mood': 'Humeur (sur 5)',
  'insights.table.impact': 'Impact (sur 3)',
  'insights.table.answers': 'Réponses',
  'insights.table.ratedActions': 'Actions évaluées',
  'insights.table.participants': 'Participants',
  'insights.table.month': 'Mois',
  'insights.table.created': 'Créées',
  'insights.table.closed': 'Clôturées',
  'insights.table.untitled': 'Session sans titre',

  'insights.words.title': "Ce dont l'équipe parle",
  'insights.words.intro':
    "Les mots qui reviennent le plus souvent sur les cartes que toute l'équipe a pu lire, classés selon le nombre de cartes qui les contiennent. Les mots courants, les nombres et les mots d'une lettre sont écartés, et les cartes qu'une session masque encore ne sont pas lues.",
  'insights.words.cardsRead_one': '{count} carte lue',
  'insights.words.cardsRead_other': '{count} cartes lues',
  'insights.words.listLabel': 'Mots les plus fréquents',
  'insights.words.count_one': '{count} carte',
  'insights.words.count_other': '{count} cartes',
  'insights.words.empty': "Aucune carte lisible par toute l'équipe sur cette période.",
  'insights.words.noWord': 'Les cartes de cette période ne contiennent que des mots courants.',
};

export default insights;
