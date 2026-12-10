/**
 * What a search of the company directory is made of, written once for the
 * server and the screens (`docs/agents/directory.md`): the invitation dialog
 * sends a query only once it is long enough, and the server sends the
 * directory only the words this module keeps.
 */

/** Letters (or digits) a query needs before it is sent: one letter matches half a company. */
export const DIRECTORY_MIN_QUERY_LENGTH = 2;
/** What the field takes, and the server reads, of a query. */
export const DIRECTORY_MAX_QUERY_LENGTH = 64;
const DIRECTORY_MAX_TERMS = 4;

/**
 * The words of a query, as each directory is asked for them: split on spaces,
 * four at most, each kept to the letters, digits and the few signs a name or
 * an address holds (`-`, `.`, `_`, `@`, an apostrophe). Nothing a directory's
 * own syntax reads (quotes, parentheses, `*`, `\`) survives, so no query can
 * become another query.
 *
 * @param {unknown} query
 * @returns {string[]}
 */
export const directoryTerms = (query) => {
  if (typeof query !== 'string') return [];
  return query
    .normalize('NFC')
    .slice(0, DIRECTORY_MAX_QUERY_LENGTH)
    .split(/\s+/u)
    .map((term) => term.replace(/[^\p{L}\p{M}\p{N}.\-_@'’]/gu, ''))
    .filter((term) => term.length > 0)
    .slice(0, DIRECTORY_MAX_TERMS);
};

/**
 * Whether the words hold enough letters or digits to be sent.
 *
 * @param {string[]} terms
 */
export const directoryQueryLongEnough = (terms) =>
  terms.join('').replace(/[^\p{L}\p{N}]/gu, '').length >= DIRECTORY_MIN_QUERY_LENGTH;
