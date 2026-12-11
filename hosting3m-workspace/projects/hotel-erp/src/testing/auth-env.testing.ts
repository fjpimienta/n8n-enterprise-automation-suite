import { AUTH_ENV_CONFIG, AuthEnvironmentConfig } from 'core-auth';

/** Static, non-functional values: specs never reach a real backend. */
export const TEST_AUTH_ENV_CONFIG: AuthEnvironmentConfig = {
  apiUrl_crud: 'https://example.invalid/webhook/crud/v5',
  apiUrl_token: 'https://example.invalid/webhook/v3/genera-token',
  apiUrl_ai: 'https://example.invalid/webhook/v4/ai/chat',
  system_id: 'dashboard',
};

/** Provider for specs whose components inject AuthService (which requires AUTH_ENV_CONFIG). */
export const provideTestAuthEnv = () => ({ provide: AUTH_ENV_CONFIG, useValue: TEST_AUTH_ENV_CONFIG });
