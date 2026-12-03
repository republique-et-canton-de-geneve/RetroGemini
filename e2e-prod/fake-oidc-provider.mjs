// The OpenID provider of the single sign-on browser suite
// (`playwright.sso.config.ts`, `e2e-prod/sso.spec.ts`): the unit suites' fake
// provider (`__tests__/helpers/fakeOidcProvider.mjs`) on a fixed port, with its
// sign-in form, so a browser signs in by typing a username as at a real one.
import { startFakeOidcProvider } from '../__tests__/helpers/fakeOidcProvider.mjs';

const provider = await startFakeOidcProvider({
  port: Number(process.env.FAKE_OIDC_PORT || 34310),
  clientId: 'retrogemini-e2e',
  clientSecret: 'e2e-oidc-client-secret-not-for-production',
  autoLogin: null
});

console.info(`[fake-oidc] issuer ${provider.issuer}`);
