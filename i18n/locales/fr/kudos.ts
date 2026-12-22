// French messages for kudos (docs/agents/session-tools.md). Every key
// starts with "kudos.".
import type en from '../en/kudos';

const kudos: Record<keyof typeof en, string> = {
  // The tab of the session tools dialog.
  'kudos.tab': 'Kudos',
  'kudos.intro': 'Remerciez une personne de l’équipe pour ce qu’elle a fait. Tous les participants de la session voient les kudos.',
  'kudos.introAnonymous': 'Remerciez une personne de l’équipe pour ce qu’elle a fait. Cette session est anonyme\u00a0: personne ne voit qui envoie les kudos.',
  // The six kinds, on screen and in the meeting export: the words a team
  // writes on a kudos card, not the English ones translated ("Quelle fierté",
  // "Quel bonheur" read so).
  'kudos.kindLegend': 'Type de kudos',
  'kudos.kind.thanks': 'Merci',
  'kudos.kind.greatJob': 'Bravo',
  'kudos.kind.proud': 'Chapeau',
  'kudos.kind.congrats': 'Félicitations',
  'kudos.kind.impressive': 'Impressionnant',
  'kudos.kind.happy': 'Un vrai plaisir',
  // The form.
  'kudos.recipient': 'Destinataire',
  'kudos.recipientPlaceholder': 'Choisissez une personne',
  'kudos.recipientGroup.inSession': 'Dans cette session',
  'kudos.recipientGroup.otherMembers': 'Autres membres de l’équipe',
  'kudos.message': 'Message (facultatif)',
  'kudos.messagePlaceholder': 'Que souhaitez-vous lui dire\u202f?',
  'kudos.send': 'Envoyer des kudos',
  'kudos.sent': 'Kudos envoyés à {name}.',
  'kudos.limit': 'Vous avez déjà envoyé trois kudos à {name} dans cette session, le maximum autorisé.',
  'kudos.full': 'Cette session a atteint le nombre maximal de kudos.',
  'kudos.noRecipient': 'Personne d’autre n’est dans la session pour l’instant.',
  'kudos.offline': 'Vous pourrez de nouveau envoyer des kudos dès que la session sera de retour en ligne.',
  // The facilitator's switch, and what everyone reads once it is off.
  'kudos.switch': 'Kudos dans cette session',
  'kudos.switchHint': 'Une fois les kudos désactivés, plus personne ne peut en envoyer\u202f; ceux déjà donnés restent visibles.',
  'kudos.off': 'Le facilitateur a désactivé les kudos pour cette session. Les kudos déjà donnés restent affichés.',
  // The list. Each entry reads as a card addressed to someone ("Merci pour
  // Marie" said thanks for Marie); "Envoyé par", as "De Ana" would need
  // "D’Ana" before a vowel.
  'kudos.list': 'Kudos donnés',
  'kudos.none': 'Aucun kudos pour l’instant.',
  'kudos.entry': 'Pour {recipient}\u00a0: {kind}',
  'kudos.you': 'vous',
  'kudos.from': 'Envoyé par {name}',
  'kudos.fromYou': 'De votre part',
  'kudos.someone': 'Quelqu’un',
  // The first line of a card written to give kudos: content, written in the
  // session's language (components/session/kudos/kudosCard.ts reads it back by
  // what stands before and after the name).
  'kudos.card.words': 'Pour {recipient}\u00a0: {kind}',
  // The same card on the board, and the field that writes one in a column.
  'kudos.card.to': 'Pour {recipient}',
  'kudos.card.toWhom': 'Pour',
  'kudos.card.search': 'Chercher un nom…',
  'kudos.card.found_one': '{count} personne',
  'kudos.card.found_other': '{count} personnes',
  'kudos.card.nobody': 'Personne ne porte ce nom.',
  'kudos.card.messagePlaceholder': 'Message facultatif…',
  'kudos.card.add': 'Ajouter les kudos',
  'kudos.card.discard': 'Retirer les kudos',
  // Said in a polite live region when the viewer receives one.
  'kudos.received': '{name} vous a envoyé des kudos\u00a0: {kind}',
  'kudos.receivedAnonymous': 'Vous avez reçu des kudos\u00a0: {kind}',
  // The Dashboard's Members tab.
  'kudos.memberCount_one': '{count} kudos reçu',
  'kudos.memberCount_other': '{count} kudos reçus',
  // The meeting export (utils/sessionToolsSummaryLabels.js re-declares these).
  'kudos.doc.title': 'Kudos',
  'kudos.doc.entry': 'Pour {recipient}\u00a0: {kind}',
  'kudos.doc.from': 'envoyé par {name}',
  'kudos.doc.someone': 'Quelqu’un',
  'kudos.doc.kindHeader': 'Kudos',
  'kudos.doc.recipient': 'Destinataire',
  'kudos.doc.sender': 'Envoyé par',
  'kudos.doc.message': 'Message'
};

export default kudos;
