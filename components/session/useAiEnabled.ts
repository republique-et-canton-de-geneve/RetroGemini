import { useEffect, useState } from 'react';
import { appFetch } from '../../services/publicPath';

/**
 * Whether the deployment's AI is on (`/api/ai-status`), read once per session
 * screen, by both session types. Off until the answer comes, and off when it
 * does not: every AI control of a session stays hidden then.
 */
export const useAiEnabled = (): boolean => {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let live = true;
    appFetch('/api/ai-status')
      .then((response) => response.json())
      .then((status) => { if (live) setEnabled(!!status?.enabled); })
      .catch(() => {});
    return () => { live = false; };
  }, []);
  return enabled;
};
