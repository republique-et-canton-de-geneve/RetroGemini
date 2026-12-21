/**
 * Whether an error boundary (`ErrorBoundary.tsx`) lets a render error through
 * instead of showing its fallback, when its `surfaceErrors` prop does not
 * say: in the unit tests (Vite's `test` mode) and in a browser that
 * automation drives (`navigator.webdriver`, which Playwright's Chromium sets),
 * so no test, unit or end-to-end, passes on a fallback by mistake.
 *
 * Before the boundaries, a render error unmounted the whole page and every
 * later step of an end-to-end test failed; caught, it left the header and the
 * tab bar standing, and a step that only looked at them passed. Let through,
 * it unmounts the page again, under automation alone.
 */
export const surfacesRenderErrors = ({ mode, webdriver }: { mode?: string; webdriver?: boolean }): boolean =>
  mode === 'test' || webdriver === true;
