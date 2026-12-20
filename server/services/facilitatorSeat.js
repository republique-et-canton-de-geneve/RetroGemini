/**
 * The door a team request came through, for the routes that tell the team's
 * facilitator seat apart (the agreement routes, the session persist routes).
 *
 * - `'team-password'`: the team password, or a session token it minted;
 * - `'sso'`: a token a facilitator's single sign-on link minted, or an `sso`
 *   token of the release before, which names no role and keeps the seat
 *   until it expires (docs/agents/sso.md);
 * - `'sso-participant'`: a token a participant's single sign-on link minted;
 * - `'invite'`: an invitation link's token;
 * - `null`: a token that names no door (minted before 47.0, expired since).
 *
 * The facilitator seat is the first two.
 */
const FACILITATOR_SEATS = new Set(['team-password', 'sso']);

/**
 * @param {{ authVia: unknown, sessionToken: unknown, tokenService: { validateSessionToken?: (token: unknown) => any } | undefined }} request
 * @returns {'team-password' | 'sso' | 'sso-participant' | 'invite' | null}
 */
export const credentialOf = ({ authVia, sessionToken, tokenService }) => {
  if (authVia === 'team-password') return 'team-password';
  const claims = tokenService?.validateSessionToken?.(sessionToken);
  if (!claims?.via) return null;
  return claims.via === 'sso' && claims.role === 'participant' ? 'sso-participant' : claims.via;
};

/** Whether a credential opens the team's facilitator seat. */
export const opensFacilitatorSeat = (credential) => FACILITATOR_SEATS.has(credential);
