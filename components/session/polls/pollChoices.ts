import type { MessageKey } from '../../../i18n/translate';
import type { PollPreset } from '../../../types';
import { POLL_PRESETS } from '../../../utils/polls.js';

/**
 * The answers a new poll can offer, in the one order both places that ask a
 * poll list them, all in view: the column's field (PollPicker) and the Polls
 * section's form (PollForm). Options of one's own first, as TeamRetro lists
 * them, then the ready-made scales.
 */
export const POLL_CHOICES: readonly PollPreset[] = ['custom', ...(Object.keys(POLL_PRESETS) as PollPreset[])];

/** The words of a choice. */
export const pollChoiceLabel = (preset: PollPreset): MessageKey => `polls.preset.${preset}` as MessageKey;
