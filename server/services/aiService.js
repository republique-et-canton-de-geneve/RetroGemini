/**
 * AI Service - OpenAI-compatible LLM integration for RetroGemini.
 *
 * Provides these capabilities when AI is configured and enabled: a group
 * title, ticket groupings, a retrospective summary, a release analysis, the
 * review of the actions proposed on a Discuss topic (46.0), and the check and
 * the rewording of one action (49.0).
 *
 * The service talks to any OpenAI-compatible chat completion endpoint.
 * Supports self-signed TLS certificates for internal/air-gapped deployments.
 */

import { request as outboundRequest } from './outboundHttp.js';
import { cutCodeUnits } from '../../utils/textCut.js';
import { ACTION_CHECK_REASON_MAX_LENGTH, isActionCheckVerdict, normaliseActionText } from '../../utils/actionCheck.js';

// Thirty seconds without a byte on the socket fails the call. It is an idle
// timeout, not a deadline, and no size cap applies: the AI calls behave as
// they did before the transport was shared with the Jira client.
const AI_REQUEST_TIMEOUT_MS = 30000;

// What an action is, for the automatic check and the rewording of 49.0. The
// coaching rules of the owner's test of 46.0 (see reviewActionProposals): the
// next step assigns owners, so a missing one is never a fault; a practice is
// made real by documenting it in the team's working agreements; the Scrum
// Guide (2020) sizes an improvement for the next Sprint Backlog.
const ACTION_DEFINITION =
  'An action is a one-off step the team can finish during the next sprint, alongside its work, and whose result anyone can check at the next retrospective: done or not done. ' +
  'It starts with a verb and says what will be done or produced. ' +
  'Owners and dates are not part of this: the team gives each action its owner afterwards, and every action is meant for the next sprint. ' +
  'Never call an action vague because it names no owner, person, role or date, and never say who should carry it out. ' +
  'A practice is not an action: a habit, a rule or a way of working the team means to keep ("from now on", "always", "each time", "before every", "stop doing") has no end and is never done. ' +
  'The action that makes a practice real is for the team to agree on it and write it into its team practices, its working agreements: ' +
  '"Document in our team practices: <the practice, stated precisely>". An action that does this is concrete. ';

const VERDICT_RULES =
  '"concrete": an action as defined above. ' +
  '"vague": it points at a real action but is too broad, too imprecise or too big to finish in one sprint (no clear result or scope). ' +
  '"not_an_action": a goal, a wish, a value, a complaint or a practice ("Communicate better", "Be more agile", "Stop rejecting ideas before trying them"). ';

// A rewording replaces an action's text when the person who asked chooses
// it: at most three are offered, each cut as the 48.0 suggestions were.
const REWORDINGS_MAX = 3;
const REWORDING_MAX_LENGTH = 300;

/** How two action texts are compared: normalised (utils/actionCheck.js), case ignored. */
const sameActionText = (text) => normaliseActionText(text).toLowerCase();

/**
 * The language what the AI writes onto a session is written in: the session's
 * own (`'en'`, `'fr'`), or the action's when the session has none.
 */
const languageRule = (language, what) => (language === 'fr' || language === 'en'
  ? `Write ${what} in ${language === 'fr' ? 'French' : 'English'}. `
  : `Write ${what} in the language the action is written in; if unsure, in English. `);

/**
 * The lines that describe one action's context to the AI, from what
 * server/services/proposalReviews.js → buildCheckContext built (already
 * bounded): the session, the topic and what the team wrote on it, the other
 * topics and proposals for context, and the action. Never an author.
 */
const describeActionContext = (context) => {
  const lines = [];
  const isHealthCheck = context?.sessionKind === 'healthcheck';
  lines.push(`${isHealthCheck ? 'Team health check' : 'Retrospective'}: "${context?.sessionName || 'Untitled'}"`);
  const topic = context?.topic || { kind: 'none' };
  const cards = Array.isArray(context?.cards) ? context.cards : [];
  const listCards = (heading) => {
    if (cards.length === 0) return;
    lines.push(heading);
    for (const card of cards) {
      lines.push(`- ${card.text}`);
      for (const comment of card.comments || []) lines.push(`  - comment: ${comment}`);
    }
  };
  if (topic.kind === 'group' || topic.kind === 'card') {
    const where = topic.column ? ` — column "${topic.column}"` : '';
    lines.push(`Topic (${topic.kind === 'group' ? 'a group of cards' : 'a card'}): "${topic.title || ''}"${where}`);
    listCards('Cards of the topic:');
  } else if (topic.kind === 'dimension') {
    lines.push(`Health check dimension: "${topic.title || ''}"`);
    if (topic.good) lines.push(`- when it goes well: ${topic.good}`);
    if (topic.bad) lines.push(`- when it goes badly: ${topic.bad}`);
    listCards('What team members wrote when rating it:');
  } else if (topic.kind === 'follow_up') {
    lines.push('The action was proposed after the ROTI vote (return on time invested), to improve the team\'s next sessions.');
  } else {
    lines.push('The action is not linked to a topic.');
  }
  const otherTopics = Array.isArray(context?.otherTopics) ? context.otherTopics : [];
  if (otherTopics.length > 0) {
    lines.push(isHealthCheck ? 'Other dimensions of this health check, for context only:' : 'Other topics of this retrospective, for context only:');
    for (const title of otherTopics) lines.push(`- ${title}`);
  }
  const otherProposals = Array.isArray(context?.otherProposals) ? context.otherProposals : [];
  if (otherProposals.length > 0) {
    lines.push('Other actions already proposed on this topic, for context only:');
    for (const text of otherProposals) lines.push(`- ${text}`);
  }
  return lines;
};

const createAiService = ({ dataStore }) => {
  /**
   * Load the current AI settings from global settings.
   * Returns null when AI is not configured / not enabled.
   */
  const getAiSettings = async () => {
    const settings = await dataStore.loadGlobalSettings();
    const ai = settings.ai;
    if (!ai || !ai.enabled || !ai.apiUrl) return null;
    return ai;
  };

  /**
   * Make an HTTP/HTTPS request through the shared outbound transport, which
   * lets the super admin accept a self-signed certificate.
   */
  const makeRequest = (url, options, bodyStr) => outboundRequest({
    url,
    method: options.method || 'POST',
    headers: options.headers || {},
    body: bodyStr,
    timeoutMs: AI_REQUEST_TIMEOUT_MS,
    rejectUnauthorized: options.rejectUnauthorized
  });

  /**
   * Low-level call to the OpenAI-compatible chat completion endpoint.
   * Returns both the message content and the finish_reason so callers can tell
   * when the model stopped because it ran into the output token limit.
   */
  const rawChatCompletion = async (ai, messages, overrides = {}) => {
    const url = ai.apiUrl.replace(/\/+$/, '') + '/chat/completions';

    const headers = { 'Content-Type': 'application/json' };
    if (ai.apiKey) {
      headers['Authorization'] = `Bearer ${ai.apiKey}`;
    }

    const body = {
      messages,
      temperature: overrides.temperature ?? 0.3,
      max_tokens: overrides.maxTokens ?? 512
    };
    if (ai.model) {
      body.model = ai.model;
    }

    const bodyStr = JSON.stringify(body);
    const requestOptions = {
      method: 'POST',
      headers,
      rejectUnauthorized: ai.allowSelfSignedCerts ? false : undefined
    };

    const response = await makeRequest(url, requestOptions, bodyStr);

    if (response.status < 200 || response.status >= 300) {
      throw new Error(`AI API error ${response.status}: ${(response.body || '').substring(0, 200)}`);
    }

    const data = JSON.parse(response.body);
    const choice = data.choices?.[0];
    const content = choice?.message?.content ?? '';
    return {
      // A lone UTF-16 surrogate the server escaped alone (half an emoji) is
      // replaced here, for every caller: stored as a group title or a
      // summary, PostgreSQL's jsonb refuses the team record holding it, and
      // the list of every team fails with it (docs/agents/data-persistence.md).
      content: typeof content === 'string' ? content.toWellFormed() : content,
      finishReason: choice?.finish_reason ?? null
    };
  };

  /**
   * Call the OpenAI-compatible chat completion endpoint and return the trimmed
   * message content.
   */
  const chatCompletion = async (ai, messages, overrides = {}) => {
    const { content } = await rawChatCompletion(ai, messages, overrides);
    return content.trim();
  };

  /**
   * Like chatCompletion, but resilient to small LLM output limits. When the
   * model stops because it reached max_tokens (finish_reason === 'length'), the
   * partial answer is fed back and the model is asked to continue, stitching the
   * pieces together. This prevents long syntheses (e.g. the release analysis)
   * from being silently cut off mid-sentence on internal LLMs with tight output
   * caps.
   *
   * Returns { content, truncated }, where `truncated` is true only if the model
   * was STILL unfinished after `maxContinuations` extra rounds (a safety cap
   * that guarantees the loop always terminates).
   */
  const chatCompletionWithContinuation = async (ai, messages, overrides = {}, options = {}) => {
    const maxContinuations = options.maxContinuations ?? 4;
    const conversation = [...messages];
    const parts = [];
    let finishReason = null;

    for (let round = 0; round <= maxContinuations; round++) {
      const { content, finishReason: reason } = await rawChatCompletion(ai, conversation, overrides);
      finishReason = reason;
      if (content) parts.push(content);

      // Stop once the model finishes on its own (or stops for any reason other
      // than the length cap), or if it had nothing left to add.
      if (finishReason !== 'length' || !content.trim()) break;

      // Hit the token ceiling: ask the model to resume exactly where it stopped.
      conversation.push({ role: 'assistant', content });
      conversation.push({
        role: 'user',
        content:
          'Your previous message was cut off because it reached the output length limit. ' +
          'Continue exactly where you stopped, picking up mid-sentence if needed. ' +
          'Do NOT repeat any heading, bullet or text you already wrote, and do NOT add any ' +
          'preamble such as "Continuing". If the analysis was already complete, reply with nothing.'
      });
    }

    return { content: parts.join('').trim(), truncated: finishReason === 'length', rounds: parts.length };
  };

  /**
   * Read the JSON object an LLM was asked to reply with: markdown fences and
   * prose around it are tolerated, since models add them despite the
   * instruction. Returns null when no object can be read.
   */
  const parseJsonObject = (raw) => {
    if (!raw) return null;
    let cleaned = raw.trim();
    if (cleaned.startsWith('```')) {
      cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    }
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      cleaned = cleaned.substring(firstBrace, lastBrace + 1);
    }
    try {
      const parsed = JSON.parse(cleaned);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  };

  /**
   * Suggest a concise group title given an array of ticket texts.
   * Returns null when AI is disabled.
   */
  const suggestGroupTitle = async (ticketTexts) => {
    const ai = await getAiSettings();
    if (!ai) return null;

    const ticketList = ticketTexts.map((t, i) => `${i + 1}. ${t}`).join('\n');

    const messages = [
      {
        role: 'system',
        content:
          'You are a retrospective assistant. Your job is to suggest a very short, concise group title (2-5 words max) that captures the common theme of the given tickets. Reply ONLY with the title, nothing else. IMPORTANT: You MUST reply in the SAME language as the tickets. If the tickets are in French, reply in French. If in English, reply in English. Detect the language from the ticket content and match it exactly.'
      },
      {
        role: 'user',
        content: `Here are the tickets in this group:\n${ticketList}\n\nSuggest a concise group title in the same language as the tickets above:`
      }
    ];

    return chatCompletion(ai, messages);
  };

  /**
   * Generate a retrospective summary from the full session data.
   * Returns null when AI is disabled.
   */
  const generateRetroSummary = async (sessionData) => {
    const ai = await getAiSettings();
    if (!ai) return null;

    const parts = [];

    // Columns and tickets
    if (sessionData.columns && sessionData.tickets) {
      for (const col of sessionData.columns) {
        const colTickets = sessionData.tickets.filter(t => t.colId === col.id);
        if (colTickets.length > 0) {
          parts.push(`## ${col.title}`);
          for (const t of colTickets) {
            const groupInfo = t.groupId
              ? (() => {
                  const g = sessionData.groups?.find(g => g.id === t.groupId);
                  return g?.title ? ` [Group: ${g.title}]` : '';
                })()
              : '';
            parts.push(`- ${t.text}${groupInfo}`);
          }
        }
      }
    }

    // Actions
    if (sessionData.actions?.length) {
      parts.push('\n## Action Items');
      for (const a of sessionData.actions) {
        const status = a.done ? '(done)' : '(open)';
        parts.push(`- ${a.text} ${status}`);
      }
    }

    // Happiness
    if (sessionData.happiness && Object.keys(sessionData.happiness).length > 0) {
      const values = Object.values(sessionData.happiness);
      const avg = (values.reduce((sum, v) => sum + v, 0) / values.length).toFixed(1);
      parts.push(`\n## Team Happiness: ${avg}/5 average (${values.length} votes)`);
    }

    // ROTI
    if (sessionData.roti && Object.keys(sessionData.roti).length > 0) {
      const values = Object.values(sessionData.roti);
      const avg = (values.reduce((sum, v) => sum + v, 0) / values.length).toFixed(1);
      parts.push(`## ROTI: ${avg}/5 average (${values.length} votes)`);
    }

    const retroContent = parts.join('\n');

    // Nothing to summarize – avoid hallucinating a summary from thin air
    if (!retroContent.trim()) return null;

    const messages = [
      {
        role: 'system',
        content:
          'You are a retrospective assistant. Write a clear, concise summary of this retrospective session. Focus on the key themes, notable feedback, and action items. Keep it professional and actionable. IMPORTANT: You MUST reply in the SAME language as the tickets and actions below. If the tickets are in French, write your summary in French. If in English, write in English. Detect the language from the content and match it exactly. Write 3-6 sentences.'
      },
      {
        role: 'user',
        content: `Retrospective: "${sessionData.name || 'Untitled'}"\n\n${retroContent}\n\nWrite a summary of this retrospective in the same language as the content above:`
      }
    ];

    return chatCompletion(ai, messages);
  };

  /**
   * Build a textual digest of one retrospective for inclusion in a multi-retro
   * analysis prompt. Intentionally compact: focuses on the signals that matter
   * for spotting recurring drivers, anchors, practice changes and new tools.
   */
  const buildRetroDigest = (retro, memberNameById = new Map()) => {
    const bodyLines = [];
    const nameFor = (id) => (id && memberNameById.get(id)) || null;

    if (Array.isArray(retro.columns) && Array.isArray(retro.tickets)) {
      for (const col of retro.columns) {
        const colTickets = retro.tickets.filter((t) => t.colId === col.id);
        if (colTickets.length === 0) continue;
        bodyLines.push(`#### ${col.title}`);
        for (const t of colTickets) {
          let groupInfo = '';
          if (t.groupId) {
            const g = (retro.groups || []).find((gr) => gr.id === t.groupId);
            if (g?.title) groupInfo = ` [Group: ${g.title}]`;
          }
          const voteCount = Array.isArray(t.votes) ? t.votes.length : 0;
          const votes = voteCount > 0 ? ` (${voteCount} vote${voteCount > 1 ? 's' : ''})` : '';
          const authorName = nameFor(t.authorId);
          const author = authorName ? ` — by ${authorName}` : '';
          bodyLines.push(`- ${t.text}${author}${groupInfo}${votes}`);
          // Ticket comments carry useful discussion context and already embed
          // the commenter's name.
          if (Array.isArray(t.comments)) {
            for (const c of t.comments) {
              if (c && typeof c.text === 'string' && c.text.trim()) {
                const commenter = c.authorName ? `${c.authorName}: ` : '';
                bodyLines.push(`  - comment — ${commenter}${c.text}`);
              }
            }
          }
        }
      }
    }

    if (Array.isArray(retro.actions) && retro.actions.length > 0) {
      const actionable = retro.actions.filter((a) => a && a.type !== 'proposal' && a.text);
      if (actionable.length > 0) {
        bodyLines.push('#### Actions');
        for (const a of actionable) {
          const status = a.done ? '(done)' : '(open)';
          const assigneeName = nameFor(a.assigneeId);
          const assignee = assigneeName ? ` → ${assigneeName}` : '';
          bodyLines.push(`- ${a.text} ${status}${assignee}`);
        }
      }
    }

    if (typeof retro.reviewSummary === 'string' && retro.reviewSummary.trim()) {
      bodyLines.push('#### Facilitator summary');
      bodyLines.push(retro.reviewSummary.trim());
    }

    if (retro.happiness && Object.keys(retro.happiness).length > 0) {
      const values = Object.values(retro.happiness);
      const avg = (values.reduce((sum, v) => sum + v, 0) / values.length).toFixed(1);
      bodyLines.push(`Team happiness: ${avg}/5 (${values.length} votes)`);
    }

    if (retro.roti && Object.keys(retro.roti).length > 0) {
      const values = Object.values(retro.roti);
      const avg = (values.reduce((sum, v) => sum + v, 0) / values.length).toFixed(1);
      bodyLines.push(`ROTI: ${avg}/5 (${values.length} votes)`);
    }

    if (bodyLines.length === 0) return '';

    const heading = `### ${retro.name || 'Untitled retrospective'}${retro.date ? ` (${retro.date})` : ''}`;
    return [heading, ...bodyLines].join('\n');
  };

  // Default system prompt used when the facilitator picks the standard
  // "release summary" mode. Kept as a constant so the unit tests can assert
  // that the structured headings are part of the prompt.
  const DEFAULT_RELEASE_SYSTEM_PROMPT =
    'You are a senior agile coach assisting a team with a release-level retrospective synthesis. ' +
    'You will receive several individual retrospectives covering successive sprints. ' +
    'Read them all and produce a single, structured analysis that helps the team prepare a release retrospective. ' +
    'Use these exact headings, in this order: ' +
    '"Drivers (what propels the team forward)", ' +
    '"Anchors (what slows the team down or holds it back)", ' +
    '"Recurring themes", ' +
    '"Practice changes", ' +
    '"New tools and experiments", ' +
    '"Notable highlights" and ' +
    '"Suggested focus for the release retrospective". ' +
    'Under each heading, provide a short paragraph or bullet list. ' +
    'Be concrete: cite the recurring topics, surface what changed across sprints, and avoid empty generalities. ' +
    'If a section has no signal, write "Nothing notable" rather than inventing content. ' +
    'IMPORTANT: Reply in the SAME language as the retrospectives below. ' +
    'If they are in French, write in French; if in English, write in English. Detect the dominant language and match it.';

  /**
   * Generate a release-level analysis across several retrospectives.
   *
   * Prompt modes:
   *  - mode === 'custom': the caller fully replaces the system prompt with
   *    `customPrompt`. The default release-summary template is NOT applied.
   *  - mode === 'default' (or anything else): the default template is used
   *    and `additionalInstructions`, when provided, is appended as extra
   *    guidance on top of the default behaviour.
   *
   * Returns null when AI is disabled or the retrospectives have no content.
   */
  const generateReleaseAnalysis = async ({
    retrospectives,
    releaseLabel,
    mode,
    additionalInstructions,
    customPrompt,
    members
  } = {}) => {
    const ai = await getAiSettings();
    if (!ai) return null;

    if (!Array.isArray(retrospectives) || retrospectives.length === 0) {
      return null;
    }

    // Resolve ticket authors / action assignees into names so the synthesis can
    // reason about who did what and when (e.g. the last retro a member added a
    // ticket to).
    const memberNameById = new Map(
      (Array.isArray(members) ? members : [])
        .filter((m) => m && typeof m.id === 'string' && typeof m.name === 'string')
        .map((m) => [m.id, m.name])
    );

    const digests = retrospectives
      .map((retro) => buildRetroDigest(retro, memberNameById))
      .filter((digest) => digest && digest.trim());

    if (digests.length === 0) return null;

    const retroNames = retrospectives
      .map((r) => r.name)
      .filter((name) => typeof name === 'string' && name.trim())
      .join(', ');

    const releaseHeading = releaseLabel && releaseLabel.trim()
      ? `Release: "${releaseLabel.trim()}"`
      : `Period covering ${retrospectives.length} retrospective${retrospectives.length > 1 ? 's' : ''}`;

    const trimmedCustom = typeof customPrompt === 'string' ? customPrompt.trim() : '';
    const trimmedExtra = typeof additionalInstructions === 'string' ? additionalInstructions.trim() : '';

    const useCustom = mode === 'custom' && trimmedCustom;

    let systemContent;
    if (useCustom) {
      // Custom mode fully replaces the default template — facilitator owns the prompt.
      systemContent = trimmedCustom;
    } else {
      systemContent = DEFAULT_RELEASE_SYSTEM_PROMPT;
      if (trimmedExtra) {
        systemContent += `\n\nAdditional instructions from the facilitator:\n${trimmedExtra}`;
      }
    }

    const dataBlock =
      `${releaseHeading}\n` +
      `Retrospectives included: ${retroNames || '(unnamed)'}\n\n` +
      `Below are the digests of each retrospective in chronological order as provided:\n\n` +
      digests.join('\n\n---\n\n');

    // The trailing instruction is the last thing the model reads and therefore
    // dominates. In default mode it must ask for the release summary; in custom
    // mode it must defer to (and restate) the facilitator's own request, or the
    // built-in "produce the release analysis" directive would override the
    // custom prompt and always yield the standard synthesis.
    const userContent = useCustom
      ? `${dataBlock}\n\n` +
        `Using the retrospective data above as your source material, complete the following request. ` +
        `Reply in the same language as the retrospectives above unless the request specifies otherwise.\n\n` +
        `Request:\n${trimmedCustom}`
      : `${dataBlock}\n\n` +
        `Produce the release analysis now, in the same language as the retrospectives above.`;

    const messages = [
      { role: 'system', content: systemContent },
      { role: 'user', content: userContent }
    ];

    // Release syntheses are long (7 sections across several sprints), so use a
    // generous per-call budget and auto-continue if the model still hits its
    // output limit, so the analysis is never silently cut off mid-sentence.
    const { content } = await chatCompletionWithContinuation(
      ai,
      messages,
      { temperature: 0.4, maxTokens: 2048 },
      { maxContinuations: 4 }
    );
    return content;
  };

  /**
   * Suggest ticket groupings (clusters) given a list of tickets, scoped per
   * column. The LLM proposes clusters of 2+ tickets that share a theme; the
   * facilitator validates each suggestion before it becomes a real group.
   *
   * Input: tickets = [{ id, text, colId, colTitle? }]
   * Returns: { groups: [{ title, ticketIds }] } or null when AI is disabled.
   *
   * The LLM is instructed to reply with strict JSON. We harden parsing by
   * stripping common markdown fences and ignoring any ticket id the LLM
   * may have invented.
   */
  const suggestTicketGroups = async (tickets) => {
    const ai = await getAiSettings();
    if (!ai) return null;

    if (!Array.isArray(tickets) || tickets.length < 2) {
      return { groups: [] };
    }

    const validIds = new Set(tickets.map((t) => t.id));

    // Build a compact, columnized listing so the LLM understands context.
    const byColumn = new Map();
    for (const t of tickets) {
      const key = t.colTitle || t.colId || 'Tickets';
      if (!byColumn.has(key)) byColumn.set(key, []);
      byColumn.get(key).push(t);
    }
    const sections = [];
    for (const [colTitle, colTickets] of byColumn.entries()) {
      sections.push(`## ${colTitle}`);
      for (const t of colTickets) {
        sections.push(`- [${t.id}] ${t.text}`);
      }
    }
    const ticketListing = sections.join('\n');

    const messages = [
      {
        role: 'system',
        content:
          'You are a retrospective assistant helping a facilitator group tickets that share a theme. ' +
          'You will receive tickets organized by column. Identify 1 to 7 clusters of tickets that genuinely belong together. ' +
          'Rules: ' +
          '(1) Every ticket id you return MUST come from the provided list — never invent ids. ' +
          '(2) Only cluster tickets that share a clear theme; tickets that do not fit any cluster MUST be omitted. ' +
          '(3) Each cluster must contain at least 2 distinct ticket ids. ' +
          '(4) Each ticket id appears in at most one cluster. ' +
          '(5) Prefer clustering tickets from the same column, but cross-column clusters are allowed when the theme is clearly shared. ' +
          '(6) For each cluster, propose a concise title (2 to 5 words) in the SAME language as the tickets. ' +
          'Reply with valid JSON only — no markdown, no prose, no code fences. ' +
          'Schema: {"groups":[{"title":"...","ticketIds":["id1","id2",...]}]}. ' +
          'If no meaningful clusters exist, return {"groups":[]}.'
      },
      {
        role: 'user',
        content:
          `Tickets to consider (organized by column):\n${ticketListing}\n\n` +
          `Respond now with the JSON object only.`
      }
    ];

    const raw = await chatCompletion(ai, messages, { temperature: 0.2, maxTokens: 800 });
    const parsed = parseJsonObject(raw);
    if (!parsed || !Array.isArray(parsed.groups)) {
      return { groups: [] };
    }

    const usedIds = new Set();
    const sanitizedGroups = [];
    for (const g of parsed.groups) {
      if (!g || typeof g !== 'object') continue;
      // Never half an emoji: the title is stored (utils/textCut.js). A lone
      // surrogate the model escaped is replaced first: PostgreSQL's jsonb
      // refuses one in a stored record (docs/agents/data-persistence.md).
      const title = typeof g.title === 'string' ? cutCodeUnits(g.title.toWellFormed().trim(), 80) : '';
      if (!Array.isArray(g.ticketIds)) continue;
      const ids = [];
      for (const rawId of g.ticketIds) {
        if (typeof rawId !== 'string') continue;
        if (!validIds.has(rawId)) continue;
        if (usedIds.has(rawId)) continue;
        ids.push(rawId);
        usedIds.add(rawId);
      }
      if (ids.length >= 2) {
        sanitizedGroups.push({ title, ticketIds: ids });
      }
    }

    return { groups: sanitizedGroups };
  };

  /**
   * Review the actions proposed on one Discuss topic (46.0). Each proposal is
   * judged `concrete`, `vague` (too broad to carry out) or `not_an_action` (a
   * goal or a wish, "Communicate better"); one that is not concrete comes back
   * with a short reason and up to three concrete actions grounded in the
   * topic's cards. Only the facilitator's screen asks, and shows the answer.
   *
   * Input (bounded by the route): { retroName, language: 'en' | 'fr', topic:
   * { title, column?, isGroup }, cards: [{ text, comments }], proposals:
   * [{ id, text, accepted }], otherTopics: [title], otherProposals?: [text] }.
   * The screen sends one proposal at a time (48.0), with the topic's other
   * proposals as `otherProposals`: context only, never reviewed, and never
   * suggested again.
   * Returns { reviews: [{ id, verdict, reason, suggestions }] }, one review at
   * most per proposal sent, or null when AI is disabled.
   */
  const reviewActionProposals = async ({ retroName, language, topic, cards, proposals, otherTopics, otherProposals } = {}) => {
    const ai = await getAiSettings();
    if (!ai) return null;
    if (!Array.isArray(proposals) || proposals.length === 0) return { reviews: [] };

    const lines = [`Retrospective: "${retroName || 'Untitled'}"`];
    const where = topic?.column ? ` — column "${topic.column}"` : '';
    lines.push(`Topic (${topic?.isGroup ? 'a group of cards' : 'a card'}): "${topic?.title || ''}"${where}`);
    if (Array.isArray(cards) && cards.length > 0) {
      lines.push('Cards of the topic:');
      for (const card of cards) {
        lines.push(`- ${card.text}`);
        for (const comment of card.comments || []) lines.push(`  - comment: ${comment}`);
      }
    }
    if (Array.isArray(otherTopics) && otherTopics.length > 0) {
      lines.push('Other topics of this retrospective, for context only:');
      for (const title of otherTopics) lines.push(`- ${title}`);
    }
    if (Array.isArray(otherProposals) && otherProposals.length > 0) {
      lines.push('Other actions already proposed on this topic, for context only (do not review them):');
      for (const text of otherProposals) lines.push(`- ${text}`);
    }
    lines.push('Proposed actions to review:');
    for (const proposal of proposals) {
      lines.push(`- [${proposal.id}] ${proposal.text}${proposal.accepted ? ' (already accepted)' : ''}`);
    }

    const fallbackLanguage = language === 'fr' ? 'French' : 'English';
    const messages = [
      {
        role: 'system',
        // The coaching rules follow the owner's test of 46.0: the next step
        // of a retrospective assigns owners, so a missing one is never a
        // fault here, and a practice is made real by documenting it in the
        // team's working agreements, the usual home of a retrospective's
        // standing norms. The Scrum Guide (2020) sizes an improvement for the
        // next Sprint Backlog: an action is finished within one sprint.
        content:
          'You are an experienced agile coach. A retrospective facilitator asks you to check the actions the team proposed on one discussion topic, ' +
          'so that every action the team keeps is one it can carry out during the next sprint. ' +
          'An action is a one-off step the team can finish during the next sprint, alongside its work, and whose result anyone can check at the next retrospective: done or not done. ' +
          'It starts with a verb and says what will be done or produced. ' +
          'Owners and dates are not part of this review: the next step of the retrospective assigns each action its owner, and every action is meant for the next sprint. ' +
          'Never call a proposal vague because it names no owner, person, role or date, never say who should carry it out, and put no owner or date in a suggestion. ' +
          'A practice is not an action: a habit, a rule or a way of working the team means to keep ("from now on", "always", "each time", "before every", "stop doing") has no end and is never done. ' +
          'The action that makes a practice real is for the team to agree on it and write it into its team practices, its working agreements: ' +
          '"Document in our team practices: <the practice, stated precisely>". A proposal that does this is concrete. ' +
          'Judge each proposal: ' +
          '"concrete": an action as defined above. ' +
          '"vague": it points at a real action but is too broad, too imprecise or too big to finish in one sprint (no clear result or scope). ' +
          '"not_an_action": a goal, a wish, a value, a complaint or a practice ("Communicate better", "Be more agile", "Stop rejecting ideas before trying them"). ' +
          'For each proposal that is not concrete, give a one-sentence reason and 2 to 3 actions, as defined above, that reach its intent, grounded in the topic and its cards; each has at most 25 words. ' +
          'A suggestion is never a practice: when the answer is a new way of working, one suggestion documents it ("Document in our team practices: …") and the others are one-off steps. ' +
          'For a proposal too big for one sprint, suggest its first step that fits in one. ' +
          'When the cause lies outside the team\'s reach (another team, management), suggest the step the team itself can take: a specific request, a proposal to prepare, a point to raise. ' +
          'Never invent names, tools or facts the cards do not mention. Never suggest an action already proposed on the topic. ' +
          'For a concrete proposal, leave the reason empty and give no suggestions. ' +
          `Write the reasons and suggestions in the language of the cards and proposals; if unsure, in ${fallbackLanguage}. ` +
          'Reply with valid JSON only — no markdown, no prose, no code fences. ' +
          'Schema: {"reviews":[{"id":"<proposal id>","verdict":"concrete"|"vague"|"not_an_action","reason":"...","suggestions":["..."]}]}. ' +
          'Review every proposal exactly once, with the ids given.'
      },
      { role: 'user', content: `${lines.join('\n')}\n\nRespond now with the JSON object only.` }
    ];

    // Twenty vague proposals, each with a reason and three suggestions, can
    // reach the output limit, and a reply cut there loses its closing
    // brackets. It is continued where it stopped, as the release analysis is.
    // The reply is read first: a model that finished its JSON and kept
    // writing to the limit still answers. Only a reply that cannot be read
    // after being cut or continued is an error (`ai_error`), never an empty
    // review; one read whole in one round that holds no reviews reviews nothing.
    const { content, truncated, rounds } = await chatCompletionWithContinuation(
      ai,
      messages,
      { temperature: 0.3, maxTokens: 2000 },
      { maxContinuations: 2 }
    );
    const parsed = parseJsonObject(content);
    if (!parsed || !Array.isArray(parsed.reviews)) {
      if (truncated) throw new Error('AI action review was cut at the output limit');
      if (rounds > 1) throw new Error('AI action review could not be read once continued');
      return { reviews: [] };
    }

    const asked = new Set(proposals.map((proposal) => proposal.id));
    const reviewed = new Set();
    const reviews = [];
    for (const review of parsed.reviews) {
      if (!review || typeof review !== 'object') continue;
      const { id, verdict } = review;
      if (typeof id !== 'string' || !asked.has(id) || reviewed.has(id)) continue;
      if (!isActionCheckVerdict(verdict)) continue;
      reviewed.add(id);
      // Shown on the facilitator's screen, and a suggestion becomes a
      // proposal's text, stored: never half an emoji (utils/textCut.js), and
      // never a lone surrogate the model escaped, which PostgreSQL's jsonb
      // refuses in a stored record (docs/agents/data-persistence.md).
      const reason = typeof review.reason === 'string' ? cutCodeUnits(review.reason.toWellFormed().trim(), 300) : '';
      const suggestions = verdict === 'concrete' || !Array.isArray(review.suggestions)
        ? []
        : review.suggestions
          .filter((suggestion) => typeof suggestion === 'string' && suggestion.trim())
          .map((suggestion) => cutCodeUnits(suggestion.toWellFormed().trim(), 300))
          .slice(0, 3);
      reviews.push({ id, verdict, reason, suggestions });
    }
    return { reviews };
  };

  /**
   * Check one action added in a session (49.0): is it one the team can carry
   * out? `context` is what proposalReviews.js → buildCheckContext built from
   * the stored session. Returns `{ verdict, reason }` — `reason` one sentence
   * for every verdict, in the session's language, at most 300 code units — or
   * null when AI is disabled. Throws on an answer it cannot read: the caller
   * stores a failure and tries again later.
   */
  const checkAction = async (context) => {
    const ai = await getAiSettings();
    if (!ai) return null;

    const action = context?.action || {};
    const messages = [
      {
        role: 'system',
        content:
          'You are an experienced agile coach. A team member has just added an action in one of the team\'s sessions (a retrospective or a team health check). ' +
          'Check whether it is an action the team can carry out during the next sprint, so that everyone sees it at once. ' +
          ACTION_DEFINITION +
          'Judge the action: ' + VERDICT_RULES +
          'Give one short sentence, at most 25 words, that says why, whatever the verdict: what makes a concrete action checkable, or what a vague one or one that is not an action is missing. ' +
          'Never invent names, tools or facts the context does not mention. ' +
          languageRule(context?.language, 'the reason') +
          'Reply with valid JSON only — no markdown, no prose, no code fences. ' +
          'Schema: {"verdict":"concrete"|"vague"|"not_an_action","reason":"..."}.'
      },
      {
        role: 'user',
        content: [
          ...describeActionContext(context),
          `Action to check: ${action.text || ''}${action.accepted ? ' (already accepted)' : ''}`
        ].join('\n') + '\n\nRespond now with the JSON object only.'
      }
    ];

    const { content } = await chatCompletionWithContinuation(ai, messages, { temperature: 0.2, maxTokens: 400 }, { maxContinuations: 1 });
    const parsed = parseJsonObject(content);
    if (!parsed || !isActionCheckVerdict(parsed.verdict)) throw new Error('AI action check could not be read');
    // Shown to everyone in the session, and stored there: never half an emoji,
    // never a lone surrogate the model escaped (docs/agents/data-persistence.md).
    const reason = typeof parsed.reason === 'string'
      ? cutCodeUnits(parsed.reason.toWellFormed().trim(), ACTION_CHECK_REASON_MAX_LENGTH)
      : '';
    return { verdict: parsed.verdict, reason };
  };

  /**
   * Reword one action of a session (49.0), on the request of the facilitator
   * or of its author: texts that would replace the action's own, never
   * another action. `context` is what proposalReviews.js → buildCheckContext
   * built from the stored session, with `check`, the action's current verdict
   * and its reason (`{ verdict, reason }`) or null. Returns `{ rewordings }`,
   * one to three texts in the session's language, none the action's own text
   * nor a text already proposed on its topic, or null when AI is disabled.
   * Throws on an answer it cannot read or that holds no rewording: the route
   * answers `ai_error`.
   */
  const rewordAction = async (context) => {
    const ai = await getAiSettings();
    if (!ai) return null;

    const action = context?.action || {};
    const check = context?.check;
    const messages = [
      {
        role: 'system',
        content:
          'You are an experienced agile coach. A team member asks you to reword one action of the team\'s session (a retrospective or a team health check), ' +
          'so that it becomes an action the team can carry out during the next sprint. ' +
          ACTION_DEFINITION +
          'Give 2 to 3 rewordings of the action, each an action as defined above, with at most 25 words. ' +
          'Each keeps the intent of the action and replaces its text: it is the same action, written so that it can be done, never another action next to it. ' +
          'For an action too big for one sprint, a rewording is its first step that fits in one. ' +
          'When the action is a practice, one rewording documents it ("Document in our team practices: …"). ' +
          'When the cause lies outside the team\'s reach (another team, management), a rewording is the step the team itself can take: a specific request, a proposal to prepare, a point to raise. ' +
          'Put no owner, person, role or date in a rewording. ' +
          'Never invent names, tools or facts the context does not mention. Never repeat an action already proposed on the topic. ' +
          languageRule(context?.language, 'the rewordings') +
          'Reply with valid JSON only — no markdown, no prose, no code fences. ' +
          'Schema: {"rewordings":["..."]}.'
      },
      {
        role: 'user',
        content: [
          ...describeActionContext(context),
          ...(check && isActionCheckVerdict(check.verdict)
            ? [`The check of this action: ${check.verdict}${check.reason ? ` — ${check.reason}` : ''}`]
            : []),
          `Action to reword: ${action.text || ''}${action.accepted ? ' (already accepted)' : ''}`
        ].join('\n') + '\n\nRespond now with the JSON object only.'
      }
    ];

    const { content } = await chatCompletionWithContinuation(ai, messages, { temperature: 0.4, maxTokens: 500 }, { maxContinuations: 1 });
    const parsed = parseJsonObject(content);
    if (!parsed || !Array.isArray(parsed.rewordings)) throw new Error('AI rewording could not be read');

    // A rewording becomes the action's text, stored and shown to everyone:
    // never half an emoji, never a lone surrogate the model escaped
    // (docs/agents/data-persistence.md). The action's own text and the
    // topic's other proposals are left out: choosing one would change
    // nothing, or make two proposals of one.
    const taken = new Set([action.text, ...(Array.isArray(context?.otherProposals) ? context.otherProposals : [])].map(sameActionText));
    const rewordings = [];
    for (const candidate of parsed.rewordings) {
      if (typeof candidate !== 'string') continue;
      const text = cutCodeUnits(candidate.toWellFormed().trim(), REWORDING_MAX_LENGTH);
      const compared = sameActionText(text);
      if (!compared || taken.has(compared)) continue;
      taken.add(compared);
      rewordings.push(text);
      if (rewordings.length === REWORDINGS_MAX) break;
    }
    if (rewordings.length === 0) throw new Error('AI answered no rewording');
    return { rewordings };
  };

  return {
    getAiSettings,
    suggestGroupTitle,
    suggestTicketGroups,
    generateRetroSummary,
    generateReleaseAnalysis,
    reviewActionProposals,
    checkAction,
    rewordAction
  };
};

export { createAiService };
