// French messages for kudos (docs/agents/session-tools.md). Every key
// starts with "kudos.".
import type en from '../en/kudos';

const kudos: Record<keyof typeof en, string> = {
  // The tab of the session tools dialog.
  'kudos.tab': 'Kudos',
  'kudos.intro': 'Dites merci à une personne de l’équipe pour ce qu’elle a fait. Tout le monde dans la session lit les kudos.',
  'kudos.introAnonymous': 'Dites merci à une personne de l’équipe pour ce qu’elle a fait. Cette session est anonyme\u00a0: personne ne lit qui a envoyé des kudos.',
  // The six kinds, on screen and in the meeting export.
  'kudos.kindLegend': 'Type de kudos',
  'kudos.kind.thanks': 'Merci',
  'kudos.kind.greatJob': 'Bravo',
  'kudos.kind.proud': 'Quelle fierté',
  'kudos.kind.congrats': 'Félicitations',
  'kudos.kind.impressive': 'Impressionnant',
  'kudos.kind.happy': 'Quel bonheur',
  // The form.
  'kudos.recipient': 'Destinataire',
  'kudos.recipientPlaceholder': 'Choisissez une personne',
  'kudos.message': 'Message (facultatif)',
  'kudos.messagePlaceholder': 'Que souhaitez-vous dire\u202f?',
  'kudos.send': 'Envoyer des kudos',
  'kudos.sent': 'Kudos envoyés à {name}.',
  'kudos.limit': 'Vous avez donné trois kudos à {name} dans cette session\u00a0: c’est le maximum qu’une personne peut en donner à une autre.',
  'kudos.full': 'Cette session contient autant de kudos qu’elle le peut.',
  'kudos.noRecipient': 'Personne d’autre n’est encore dans la session.',
  'kudos.offline': 'Les kudos pourront de nouveau être envoyés dès que la session sera de retour en ligne.',
  // The facilitator's switch, and what everyone reads once it is off.
  'kudos.switch': 'Kudos dans cette session',
  'kudos.switchHint': 'Désactivés, personne ne peut envoyer de kudos\u202f; les kudos déjà donnés restent lisibles.',
  'kudos.off': 'Le facilitateur a désactivé les kudos pour cette session. Les kudos déjà donnés restent ici.',
  // The list.
  'kudos.list': 'Kudos donnés',
  'kudos.none': 'Aucun kudos pour l’instant.',
  'kudos.entry': '{kind} pour {recipient}',
  'kudos.you': 'vous',
  'kudos.from': 'De {name}',
  'kudos.fromYou': 'De votre part',
  'kudos.someone': 'Quelqu’un',
  // Said in a polite live region when the viewer receives one.
  'kudos.received': '{name} vous a envoyé des kudos\u00a0: {kind}',
  'kudos.receivedAnonymous': 'Vous avez reçu des kudos\u00a0: {kind}',
  // The Dashboard's Members tab.
  'kudos.memberCount_one': '{count} kudos reçu',
  'kudos.memberCount_other': '{count} kudos reçus',
  // The meeting export (utils/sessionToolsSummaryLabels.js re-declares these).
  'kudos.doc.title': 'Kudos',
  'kudos.doc.entry': '{kind} pour {recipient}',
  'kudos.doc.from': 'de {name}',
  'kudos.doc.someone': 'Quelqu’un',
  'kudos.doc.kindHeader': 'Kudos',
  'kudos.doc.recipient': 'Destinataire',
  'kudos.doc.sender': 'Envoyé par',
  'kudos.doc.message': 'Message'
};

export default kudos;
