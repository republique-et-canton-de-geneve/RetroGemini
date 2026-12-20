/**
 * A feedback's status as the boards show it, and as the status mail names it.
 *
 * Every feedback created since statuses exist is stored with one (`pending`,
 * `/api/feedbacks/create`), but legacy or imported data can hold none, an
 * empty one, or a code no release wrote. Both boards (`/api/feedbacks/all`,
 * `/api/super-admin/feedbacks`) show a missing or empty status as `pending`,
 * so the console's status change compares against what they show, and the
 * mail says it: it printed "undefined" for a feedback stored with no status,
 * and mailed a "change" to the Pending the team already read.
 */

// The feedback mails are English (docs/agents/email.md): the word for each
// status the console sets (`TeamFeedback.status` in types.ts).
const MAIL_LABELS = {
  pending: 'Pending',
  in_progress: 'In Progress',
  resolved: 'Resolved',
  rejected: 'Rejected'
};

/** The status both boards show for a stored one: `pending` when none is stored. */
export const shownFeedbackStatus = (stored) => stored || 'pending';

/**
 * The mail's word for a status, and `Unknown` for a code it cannot name. The
 * stored code itself is never printed: it is data, and an own-key check keeps
 * `constructor` or `toString` from reading the object's prototype.
 */
export const feedbackStatusMailLabel = (status) =>
  typeof status === 'string' && Object.prototype.hasOwnProperty.call(MAIL_LABELS, status)
    ? MAIL_LABELS[status]
    : 'Unknown';
