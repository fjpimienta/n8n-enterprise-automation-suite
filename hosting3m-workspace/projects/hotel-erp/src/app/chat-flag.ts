/**
 * Optional `chatEnabled` key of the environment file. Only an explicit `false` hides the AI chat widget: a missing key, `true`, or any
 * other value keeps the widget as before. The key is read as an unknown value so an `environment.ts` without it still compiles.
 */
export function isChatEnabled(env: object): boolean {
  return (env as Record<string, unknown>)['chatEnabled'] !== false;
}
