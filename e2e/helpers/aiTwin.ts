import http from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A stand-in for the deployment's LLM, for the specs of the AI check of an
 * action (49.0): an OpenAI-compatible `POST …/chat/completions` on 127.0.0.1,
 * saved as the AI endpoint through the super-admin AI settings route, so the
 * e2e server calls it exactly as it would call the real one. Nothing leaves
 * the machine (AGENTS.md, *Offline and air-gapped*).
 *
 * It reads the action from the last line the server writes ("Action to check:
 * …" or "Action to reword: …", server/services/aiService.js) and answers from
 * that text alone, so a spec knows the verdict it is about to read. Any other
 * request is answered 404, which the server reports as a failed AI call.
 */

export type TwinVerdict = 'concrete' | 'vague' | 'not_an_action';

export interface TwinAnswers {
  /** The verdict and reason of the action's text. */
  check: (text: string) => { verdict: TwinVerdict; reason: string };
  /** The rewordings offered for the action's text. */
  reword: (text: string) => string[];
}

export interface AiTwin {
  /** The base URL to save as the AI endpoint. */
  url: string;
  /** Every action asked about, in order: `check: <text>` or `reword: <text>`. */
  asked: string[];
  close: () => Promise<void>;
}

const ACCEPTED_SUFFIX = ' (already accepted)';

/** The action's text, as the server wrote it on its line, without the accepted mark. */
const actionOf = (prompt: string, label: string): string | null => {
  const line = prompt.split('\n').find((candidate) => candidate.startsWith(`${label}: `));
  if (line === undefined) return null;
  const text = line.slice(label.length + 2);
  return text.endsWith(ACCEPTED_SUFFIX) ? text.slice(0, -ACCEPTED_SUFFIX.length) : text;
};

const completion = (content: string) => JSON.stringify({
  id: 'twin',
  object: 'chat.completion',
  choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }]
});

export const startAiTwin = async (answers: TwinAnswers): Promise<AiTwin> => {
  const asked: string[] = [];
  const server = http.createServer((request, response) => {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', (chunk: string) => { body += chunk; });
    request.on('end', () => {
      let content: string | null = null;
      if (request.method === 'POST' && request.url?.endsWith('/chat/completions')) {
        try {
          const { messages } = JSON.parse(body) as { messages?: Array<{ content?: unknown }> };
          const prompt = String(messages?.at(-1)?.content ?? '');
          const reworded = actionOf(prompt, 'Action to reword');
          const checked = actionOf(prompt, 'Action to check');
          if (reworded !== null) {
            asked.push(`reword: ${reworded}`);
            content = JSON.stringify({ rewordings: answers.reword(reworded) });
          } else if (checked !== null) {
            asked.push(`check: ${checked}`);
            content = JSON.stringify(answers.check(checked));
          }
        } catch {
          content = null;
        }
      }
      if (content === null) {
        response.writeHead(404, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ error: 'not a request the twin answers' }));
        return;
      }
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end(completion(content));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/v1`,
    asked,
    close: () => new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    })
  };
};
