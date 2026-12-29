/**
 * Template of the two deployment environment files, `environment.ts` and `environment.prod.ts`. Both are git-ignored and must exist in the
 * deployment checkout with the same values. Copy this file to both names and replace every placeholder. No build uses this file.
 */
export const environment = {
  production: true,
  apiUrl_ai: '<API_URL>/<AI_CHAT_PATH>',
  apiUrl_public: '<API_URL>/<PUBLIC_PATH>',
  apiUrl_crud: '<API_URL>/<CRUD_PATH>',
};
