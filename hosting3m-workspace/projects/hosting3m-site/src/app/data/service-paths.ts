/** URL paths of the service pages (kept apart from the copy so the router does not pull the page text into the initial bundle). */
export const SERVICE_PATHS = {
  web: 'paginas-web-merida',
  automation: 'automatizacion-con-ia',
  vps: 'vps-administrado',
  consulting: 'asesoria-tecnologica-merida',
} as const;
export type ServicePageKey = keyof typeof SERVICE_PATHS;
