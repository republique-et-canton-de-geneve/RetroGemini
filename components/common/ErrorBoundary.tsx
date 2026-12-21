import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import { CARD, PRIMARY_BUTTON } from '../dashboard/dashboardLook';

/**
 * Catches a render error in what it wraps — the Dashboard's tab content, a
 * session screen — so one malformed record or one bug no longer blanks the
 * whole page (docs/agents/session-shared.md → *When a screen fails*). The
 * fallback says so in the reader's language, offers to reload, and the error
 * goes to the console with React's component stack.
 *
 * `surfaceErrors` lets the error through instead, to the boundary above or
 * the root: on by default in the unit tests, so no test passes on a fallback
 * by mistake.
 */

interface Props {
  children: ReactNode;
  surfaceErrors?: boolean;
  onReload?: () => void;
}

interface State {
  error: Error | null;
}

const ErrorFallback = ({ onReload }: { onReload: () => void }) => {
  const { t } = useTranslation();
  return (
    <div role="alert" className={`${CARD} mx-auto my-8 max-w-lg p-6 text-center`}>
      <h2 className="text-lg font-bold text-slate-900">{t('shared.errorBoundary.title')}</h2>
      <p className="mt-2 text-sm text-slate-600">{t('shared.errorBoundary.body')}</p>
      <button type="button" onClick={onReload} className={`${PRIMARY_BUTTON} mt-4`}>
        {t('shared.errorBoundary.reload')}
      </button>
    </div>
  );
};

const reloadPage = () => window.location.reload();

/** Vitest runs the unit tests in Vite's `test` mode. */
const inUnitTests = (): boolean =>
  (import.meta as ImportMeta & { env?: { MODE?: string } }).env?.MODE === 'test';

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
    if (this.props.surfaceErrors ?? inUnitTests()) throw error;
    return <ErrorFallback onReload={this.props.onReload ?? reloadPage} />;
  }
}

export default ErrorBoundary;
