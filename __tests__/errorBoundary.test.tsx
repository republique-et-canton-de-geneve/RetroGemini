import { describe, expect, it, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LanguageProvider from '../i18n/LanguageProvider';
import ErrorBoundary from '../components/common/ErrorBoundary';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { classColor, tokenContrast } from './helpers/tailwindTheme';

/**
 * A render error used to blank the whole page: nothing caught it. The
 * Dashboard's tab content and the session screens now sit in an error
 * boundary (docs/agents/session-shared.md → *When a screen fails*) that says
 * what happened in the reader's language, offers to reload, and logs the
 * error. In the unit tests it lets the error through, so no test passes on a
 * fallback by mistake; `surfaceErrors={false}` shows the fallback here.
 */

const Broken = (): never => {
  throw new Error('render failed');
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the error boundary', () => {
  it('shows a translated fallback with a reload button, and logs the error', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const reload = vi.fn();
    render(
      <LanguageProvider initialLanguage="fr">
        <ErrorBoundary surfaceErrors={false} onReload={reload}>
          <Broken />
        </ErrorBoundary>
      </LanguageProvider>
    );

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Un problème est survenu');
    const button = screen.getByRole('button', { name: 'Recharger la page' });
    // Reached and pressed from the keyboard.
    await userEvent.tab();
    expect(document.activeElement).toBe(button);
    await userEvent.keyboard('{Enter}');
    expect(reload).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls.some(call => call.some(arg => String(arg).includes('render failed')))).toBe(true);
  });

  // A session screen has no header around it, and the app reopens the session
  // a reload left: a render error that happens every time looped between the
  // fallback and a reload (review of the lane). Given a way out, the fallback
  // offers it beside the reload.
  it('offers to leave the session when given a way out, from the keyboard too', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reload = vi.fn();
    const leave = vi.fn();
    render(
      <LanguageProvider initialLanguage="fr">
        <ErrorBoundary surfaceErrors={false} onReload={reload} onLeave={leave}>
          <Broken />
        </ErrorBoundary>
      </LanguageProvider>
    );

    const button = screen.getByRole('button', { name: 'Quitter la session' });
    await userEvent.tab();
    await userEvent.tab();
    expect(document.activeElement).toBe(button);
    await userEvent.keyboard('{Enter}');
    expect(leave).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
  });

  it('says it in English too', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <LanguageProvider initialLanguage="en">
        <ErrorBoundary surfaceErrors={false}>
          <Broken />
        </ErrorBoundary>
      </LanguageProvider>
    );
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong');
    expect(screen.getByRole('button', { name: 'Reload the page' })).toBeTruthy();
    // No way out given (the Dashboard's boundaries, under the header): no second button.
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('writes its words at a measured contrast on its card', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <LanguageProvider initialLanguage="en">
        <ErrorBoundary surfaceErrors={false}>
          <Broken />
        </ErrorBoundary>
      </LanguageProvider>
    );
    const card = screen.getByRole('alert');
    const surface = classColor(card.className, 'bg');
    expect(surface).not.toBeNull();
    for (const text of [screen.getByRole('heading'), card.querySelector('p') as HTMLElement]) {
      const ink = classColor(text.className, 'text');
      expect(ink, text.textContent ?? '').not.toBeNull();
      expect(tokenContrast(ink as string, surface as string)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('renders its children when nothing fails', () => {
    render(
      <LanguageProvider initialLanguage="en">
        <ErrorBoundary><p>Fine</p></ErrorBoundary>
      </LanguageProvider>
    );
    expect(screen.getByText('Fine')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('lets the error through in the unit tests, so none passes on its fallback', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(
      <LanguageProvider initialLanguage="en">
        <ErrorBoundary><Broken /></ErrorBoundary>
      </LanguageProvider>
    )).toThrow('render failed');
  });
});

describe('where it stands', () => {
  // Read with the TypeScript parser: each screen named here renders inside an
  // <ErrorBoundary> element of its file.
  const insideBoundary = (file: string, tag: string): boolean => {
    const source = ts.createSourceFile(file, readFileSync(path.resolve(__dirname, '..', file), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    let found = false;
    let inside = false;
    const visit = (node: ts.Node, within: boolean) => {
      const opening = ts.isJsxElement(node) ? node.openingElement : ts.isJsxSelfClosingElement(node) ? node : null;
      const name = opening?.tagName.getText();
      if (name === tag) {
        found = true;
        inside = inside || within;
      }
      ts.forEachChild(node, (child) => visit(child, within || name === 'ErrorBoundary'));
    };
    visit(source, false);
    return found && inside;
  };

  // The attributes of the <ErrorBoundary> element that holds `tag`.
  const boundaryAttributes = (file: string, tag: string): string[] => {
    const source = ts.createSourceFile(file, readFileSync(path.resolve(__dirname, '..', file), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    let attributes: string[] | null = null;
    const visit = (node: ts.Node, boundary: ts.JsxOpeningElement | null) => {
      const opening = ts.isJsxElement(node) ? node.openingElement : ts.isJsxSelfClosingElement(node) ? node : null;
      const name = opening?.tagName.getText();
      if (name === tag && boundary && attributes === null) {
        attributes = boundary.attributes.properties.map((property) => property.name?.getText() ?? '');
      }
      const within = name === 'ErrorBoundary' && ts.isJsxElement(node) ? node.openingElement : boundary;
      ts.forEachChild(node, (child) => visit(child, within));
    };
    visit(source, null);
    return attributes ?? [];
  };

  it('gives each session screen a way out of its fallback', () => {
    expect(boundaryAttributes('App.tsx', 'Session')).toContain('onLeave');
    expect(boundaryAttributes('App.tsx', 'HealthCheckSession')).toContain('onLeave');
    // The Dashboard's stays under the header, which is its way out.
    expect(boundaryAttributes('App.tsx', 'Dashboard')).not.toContain('onLeave');
  });

  it('wraps the Dashboard, both session screens and every Dashboard tab', () => {
    // The Dashboard's own body reads the raw record lists before any tab
    // renders: a failure there now leaves the header, not a blank page.
    expect(insideBoundary('App.tsx', 'Dashboard')).toBe(true);
    expect(insideBoundary('App.tsx', 'Session')).toBe(true);
    expect(insideBoundary('App.tsx', 'HealthCheckSession')).toBe(true);
    for (const tab of ['DashboardAgreementsTab', 'DashboardActionsTab', 'InsightsTab', 'TeamFeedback']) {
      expect(insideBoundary('components/Dashboard.tsx', tab), tab).toBe(true);
    }
    // The tabs themselves stay usable when one tab fails.
    expect(insideBoundary('components/Dashboard.tsx', 'DashboardTabs')).toBe(false);
  });
});
