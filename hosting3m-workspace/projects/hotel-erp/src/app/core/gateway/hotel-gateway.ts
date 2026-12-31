/**
 * Hotel models served by `crud/v6`. EMPTY: every screen still uses `crud/v5`. Before adding a model, `v6/CRUD` must be published in n8n with
 * the hotel tables (`workflows/06-dynamic-crud-engine/v6/HOTEL_MODELS_RUNBOOK.md`, which also has the order of the stages).
 */
export const V6_HOTEL_MODELS: ReadonlySet<string> = new Set<string>([]);

/** Where a request goes when its model already moved to `crud/v6`; `null` leaves it untouched, on `crud/v5`. */
export function gatewayTarget(url: string, tenant: unknown, v5Base: string, v6Base: string, moved: ReadonlySet<string>): { url: string; tenant: string } | null {
  if (!v6Base || !url.startsWith(`${v5Base}/`)) return null;
  const model = url.slice(v5Base.length + 1);
  if (!moved.has(model)) return null;
  const company = Number(tenant);
  // Without an active company `v6` cannot scope the request; `v5` still does it with the verified token.
  if (!Number.isInteger(company) || company <= 0) return null;
  return { url: `${v6Base}/${model}`, tenant: String(company) };
}
