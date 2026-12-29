/**
 * Local development configuration: the `development` build, used by `ng serve hotel-website`, replaces both `environment.ts` and
 * `environment.prod.ts` with this file. The endpoints point at this machine and can never reach a production host.
 * To run against a local n8n, edit the ports/paths below in YOUR checkout only; do not commit real hosts.
 */
export const environment = {
  production: false,
  apiUrl_ai: 'http://localhost:5678/webhook/ai/chat',
  apiUrl_public: 'http://localhost:5678/webhook/public',
  apiUrl_crud: 'http://localhost:5678/webhook/crud',
};
