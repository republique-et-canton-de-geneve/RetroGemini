import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import LanguageProvider from '../i18n/LanguageProvider';
import ErrorBoundary from '../components/common/ErrorBoundary';
import { surfacesRenderErrors } from '../components/common/surfaceRenderErrors';

/**
 * Under Playwright (the dev server, or the production build), a render error
 * the boundary caught left the header and the tab bar standing, and an
 * end-to-end step that only looked at them passed (review of the lane). Only
 * the unit tests let the error through. A browser that automation drives says
 * so (`navigator.webdriver`, which Playwright's Chromium sets, as
 * e2e/insights.spec.ts checks): the error goes through there too, and the
 * page unmounts as it did before the boundaries.
 */

vi.mock('../components/common/surfaceRenderErrors', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/common/surfaceRenderErrors')>();
  return { surfacesRenderErrors: vi.fn(actual.surfacesRenderErrors) };
});

const Broken = (): never => {
  throw new Error('render failed');
};

const tree = () => (
  <LanguageProvider initialLanguage="en">
    <ErrorBoundary><Broken /></ErrorBoundary>
  </LanguageProvider>
);

const automated = (value: boolean) =>
  Object.defineProperty(window.navigator, 'webdriver', { value, configurable: true });

afterEach(() => {
  vi.restoreAllMocks();
  delete (window.navigator as { webdriver?: boolean }).webdriver;
});

describe('a render error outside the unit tests', () => {
  it('goes through in a browser that automation drives, in any mode, and to a person shows the fallback', async () => {
    const { surfacesRenderErrors: rule } = await vi.importActual<typeof import('../components/common/surfaceRenderErrors')>('../components/common/surfaceRenderErrors');
    expect(rule({ mode: 'development', webdriver: true })).toBe(true);
    expect(rule({ mode: 'production', webdriver: true })).toBe(true);
    expect(rule({ mode: 'test', webdriver: false })).toBe(true);
    expect(rule({ mode: 'development', webdriver: false })).toBe(false);
    expect(rule({ mode: 'production' })).toBe(false);
  });

  it("is decided by that rule, asked with the browser's own word", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const rule = vi.mocked(surfacesRenderErrors);
    const actual = await vi.importActual<typeof import('../components/common/surfaceRenderErrors')>('../components/common/surfaceRenderErrors');
    onTestFinished(() => { rule.mockImplementation(actual.surfacesRenderErrors); });

    automated(true);
    expect(() => render(tree())).toThrow('render failed');
    expect(rule).toHaveBeenLastCalledWith({ mode: 'test', webdriver: true });

    // As a person's browser in production would answer.
    rule.mockReturnValue(false);
    automated(false);
    render(tree());
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(rule).toHaveBeenLastCalledWith({ mode: 'test', webdriver: false });
  });
});
