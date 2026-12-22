import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import { CARD, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../dashboard/dashboardLook';
import { surfacesRenderErrors } from './surfaceRenderErrors';

/**
 * Catches a render error in what it wraps — the Dashboard's tab content, a
 * session screen — so one malformed record or one bug no longer blanks the
 * whole page (docs/agents/session-shared.md → *When a screen fails*). The
 * fallback says so in the reader's language, offers to reload, and the error
 * goes to the console with React's component stack.
 *
 * `onLeave` is a way out offered beside the reload: a session screen has no
 * header around it, and the app reopens the session a reload left, so an
 * error that happens on every render would loop between the fallback and a
 * reload.
 *
 * `surfaceErrors` lets the error through instead, to the boundary above or
 * the root: on by default in the unit tests and in a browser that automation
 * drives (surfaceRenderErrors.ts), so no test passes on a fallback by mistake.
 */

interface Props {
  children: ReactNode;
  surfaceErrors?: boolean;
  onReload?: () => void;
  onLeave?: () => void;
}

interface State {
  error: Error | null;
}

const ErrorFallback = ({ onReload, onLeave }: { onReload: () => void; onLeave?: () => void }) => {
  const { t } = useTranslation();
  return (
    <div role="alert" className={`${CARD} mx-auto my-8 max-w-lg p-6 text-center`}>
      <h2 className="text-lg font-bold text-slate-900">{t('shared.errorBoundary.title')}</h2>
      <p className="mt-2 text-sm text-slate-600">{t('shared.errorBoundary.body')}</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <button type="button" onClick={onReload} className={`${PRIMARY_BUTTON} px-4 py-2 text-sm`}>
          {t('shared.errorBoundary.reload')}
        </button>
        {onLeave && (
          <button type="button" onClick={onLeave} className={`${SECONDARY_BUTTON} px-4 py-2 text-sm`}>
            {t('shared.errorBoundary.leave')}
          </button>
        )}
      </div>
    </div>
  );
};

const reloadPage = () => window.location.reload();

/** Vitest runs the unit tests in Vite's `test` mode; Playwright's browser says automation drives it. */
const surfacesByDefault = (): boolean =>
  surfacesRenderErrors({
    mode: (import.meta as ImportMeta & { env?: { MODE?: string } }).env?.MODE,
    webdriver: typeof navigator !== 'undefined' && navigator.webdriver === true
  });

class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ErrorBoundary] A screen failed to render', error, info.componentStack);
  }

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    if (this.props.surfaceErrors ?? surfacesByDefault()) throw error;
    return <ErrorFallback onReload={this.props.onReload ?? reloadPage} onLeave={this.props.onLeave} />;
  }
}

export default ErrorBoundary;
