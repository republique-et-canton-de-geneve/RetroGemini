import type { Language } from '../../../i18n/languages';

/**
 * The words left out of "What the team writes about" (the Insights tab): the
 * function words of each language, and the words that top every
 * retrospective without naming a topic ("good", "need", "things", « bien »,
 * « besoin », « choses »).
 *
 * The list a card is read with is its retrospective's template language
 * (`insightsWords.ts`), never the reader's interface language: a French team
 * reading in English still writes French cards.
 *
 * « ça » is listed twice, as « ca » too: a keyboard without a cedilla writes
 * it so, and either form would top every French list ('ça marche', 'ça
 * bloque').
 *
 * Every entry is lower case and one word; an elided or hyphenated one is
 * written with a straight apostrophe and a hyphen-minus, as the tokenizer
 * normalizes the cards before it looks a word up. One-letter words and
 * numbers are dropped by the tokenizer itself and need no entry.
 */

const wordList = (list: string): ReadonlySet<string> => new Set(list.trim().split(/\s+/u));

const ENGLISH = wordList(`
  able about above across after afterwards again against ago ahead all almost along already also although always am
  among an and another any anybody anyone anything anyway anyways anywhere are around as at awesome away back bad be
  became because become becomes been before behind being below beside besides best better between beyond bit both but
  by came can cannot come comes cool could did do does doing done down during each either else enough etc even ever
  every everybody everyone everything everywhere few fine first for from further get gets getting go goes going gone
  good got gotten great had has have having he her here hers herself him himself his how however if in inside instead
  into is it its itself just keep kept kind know last least less let lets like lot lots made make makes making many may
  maybe me might mine more most much must my myself need needed needs neither never new next nice no nobody none nor not
  nothing now of off often ok okay on once one ones only onto or other others otherwise our ours ourselves out outside
  over own perhaps please pretty put quite rather really said same say see seem seemed seems several shall she should
  since so some somebody someone something sometimes somewhat still stuff such than that the their theirs them
  themselves then there therefore these they thing things think this those though thought through thus till to today
  too took toward towards tried try under until up upon us use used using very via want wanted wants was way ways we
  well went were what whatever when where whether which while who whom whose why will with within without worse worst
  would yes yet you your yours yourself yourselves
`);

const FRENCH = wordList(`
  afin ai aie aient aies ainsi ait alors après as assez au aucun aucune aujourd'hui auquel aussi autant autour autre
  autres aux avaient avais avait avant avec avez aviez avions avoir avons ayant beaucoup besoin besoins bien bon bonne
  bonnes bons ca ça car ce ceci cela celle celle-ci celles celui celui-ci cependant certain certaine certaines certains
  ces cet cette ceux chacun chacune chaque chez chose choses comme comment cool côté dans de déjà demain depuis dernier
  dernière des devant devez devoir devons devrait devraient dois doit doivent donc dont du elle elles en encore enfin
  ensuite entre es est est-ce est-à-dire et étaient étais était étant été êtes étions être eu eux façon faire fais
  faisait faisons fait faite faites faits fallait falloir faudrait faut fois font génial hier ici il ils je jamais
  jusque la là le les leur leurs lors lorsque lui ma mais mal manière me même mêmes mes met mettre mieux mis moi moins
  mon ne néanmoins ni niveau non nos notre nous nouveau nouveaux nouvelle nouvelles on ont or ou où oui par parce
  parfois parmi part pas pendant personne peu peut peut-être peuvent peux plupart plus plusieurs plutôt pour pourquoi
  pourraient pourrait pourtant pouvez pouvoir pouvons premier première presque prochain prochaine pu puis puisque quand
  que quel quelle quelles quelqu'un quelque quelques quels qui quoi rien sa sans se selon sera seraient serait seront
  ses si sinon soi soient soit sommes son sont sous souvent suis super sur surtout ta tant te tellement tes toi ton top
  toujours tous tout toute toutes toutefois très trop truc trucs tu un une va vais vas vers veulent veut veux via voilà
  vont vos votre voudrait vouloir voulez voulons vous vraiment
`);

export const STOP_WORDS: Readonly<Record<Language, ReadonlySet<string>>> = { en: ENGLISH, fr: FRENCH };
