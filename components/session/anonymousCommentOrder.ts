/**
 * The order an anonymous session lists comments in: by their words, never in
 * the order the raters came in. That order is the same in every dimension of
 * a health check, so the first comment of each was one person's, and the
 * participant list could put a name to it. The export sorts them the same way
 * (utils/sessionSummary.js); a named session keeps the raters' order, where
 * each comment is signed anyway.
 */
export const orderCommentsForSession = <T extends { comment: string }>(comments: T[], anonymous: boolean): T[] =>
  anonymous ? [...comments].sort((a, b) => a.comment.localeCompare(b.comment)) : comments;
