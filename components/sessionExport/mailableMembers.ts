import type { Team } from '../../types';
import { parseEmailInput } from '../../utils/emailAddress.js';

/**
 * The members the summary e-mail can go to (docs/agents/export-share.md):
 * the active roster's, with an address the mail paths accept, as the server
 * reads them when it sends. A former member is never offered.
 */
export const mailableMembers = (team: Team | null | undefined): { id: string; name: string; email: string }[] =>
  (team?.members ?? []).flatMap((member) => {
    const address = parseEmailInput(member?.email);
    return member && typeof member.id === 'string' && address.ok && address.email
      ? [{ id: member.id, name: member.name, email: address.email }]
      : [];
  });
