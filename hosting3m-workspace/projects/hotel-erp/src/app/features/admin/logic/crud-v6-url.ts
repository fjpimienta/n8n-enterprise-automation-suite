/**
 * n8n publishes a webhook with a parameter in its path under its own id: `/webhook/<id>/crud/v6/:model`. This is the id of `v6/CRUD`
 * (`workflows/06-dynamic-crud-engine/v6/v6-crud.json`). It identifies a public route; it is not a secret.
 */
const V6_WEBHOOK_ID = '586606bc-e1df-4c02-bf37-10e0a87d4bfd';

/**
 * Base URL of `crud/v6`. The deployment file only has the `crud/v5` one, so it is derived from it, replacing the version AND the
 * webhook id (each workflow has its own). An explicit `apiUrl_crud_v6` wins. Returns '' when it cannot be known: the screen then says
 * so instead of calling the wrong gateway.
 */
export function crudV6Url(env: { apiUrl_crud: string; apiUrl_crud_v6?: string }): string {
  if (env.apiUrl_crud_v6) return env.apiUrl_crud_v6.replace(/\/+$/, '');
  const v5 = /\/webhook\/(?:[^/]+\/)?crud\/v5\/*$/;
  return v5.test(env.apiUrl_crud) ? env.apiUrl_crud.replace(v5, `/webhook/${V6_WEBHOOK_ID}/crud/v6`) : '';
}
