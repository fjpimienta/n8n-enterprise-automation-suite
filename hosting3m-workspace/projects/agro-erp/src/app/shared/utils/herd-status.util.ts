/**
 * Criterio único de "hato activo" para el módulo de ganadería.
 *
 * Es el mismo criterio de las tools `count_livestock` y `list_lots` del Agente IA (MCP Server
 * Cattle, v6): si cambia aquí, cambia allá. Un animal deja de contar como hato vivo al llegar a un
 * estado terminal: vendido, muerto, finalizado o dado de baja por depuración de datos. Cualquier
 * otro `current_status` (ACTIVO, PREÑADA, VACÍA, DESARROLLO, RIESGO, CUARENTENA, EN_TRANSITO, …)
 * sigue siendo hato activo.
 *
 * Sobre BAJA_MORTANDAD: ese estado se asigna al APROBAR la baja (`sp_procesar_baja_mortandad`);
 * mientras la solicitud está pendiente (`pending_authorizations`) el animal conserva su estado
 * anterior y sigue contando.
 *
 * El historial de venta/baja no se oculta de forma permanente: las pantallas
 * exponen un selector (`HERD_STATUS_FILTER_OPTIONS`) para auditarlo cuando haga falta.
 */

/** Estados que sacan al animal del hato vivo. Comparación normalizada a MAYÚSCULAS. */
export const INACTIVE_HERD_STATUSES: readonly string[] = ['VENDIDO', 'BAJA_MORTANDAD', 'FINALIZADO', 'BAJA_DEPURACION_DATOS'];

/** `MUERTO` and `BAJA` are not statuses of the schema: the edit dialog used to offer them. Never accepted as an edit. */
const FLOW_ONLY_STATUSES: readonly string[] = [...INACTIVE_HERD_STATUSES, 'MUERTO', 'BAJA'];

/**
 * `true` for a status that takes the animal out of the herd. It is set only by its own flow (approved sale or death,
 * direct sale by an ADMIN, data cleanup), which also stores the movement; a plain edit neither sets nor removes it.
 */
export function isFlowOnlyStatus(status: string | null | undefined): boolean {
  return FLOW_ONLY_STATUSES.includes((status ?? '').trim().toUpperCase());
}

/** Opciones del selector "Estado" visible en las tablas de inventario. */
export type HerdStatusFilter = 'ACTIVOS' | 'TODOS' | 'BAJAS';

export const HERD_STATUS_FILTER_OPTIONS: ReadonlyArray<{ value: HerdStatusFilter; label: string }> = [
  { value: 'ACTIVOS', label: 'Activos' },
  { value: 'TODOS', label: 'Todos' },
  { value: 'BAJAS', label: 'Solo bajas y ventas' },
];

/** `true` si el animal cuenta como hato vivo (no vendido ni baja por mortandad). */
export function isActiveHead(animal: { current_status?: string | null } | null | undefined): boolean {
  const status = (animal?.current_status ?? '').trim().toUpperCase();
  return status === '' || !INACTIVE_HERD_STATUSES.includes(status);
}

/** Biomasa (kg) del hato: suma el peso de los animales con `isActiveHead`; sin peso válido suma 0. */
export function valuedBiomassKg(list: ReadonlyArray<{ current_status?: string | null; current_weight_kg?: number | string | null }>): number {
  return list.reduce((sum, a) => {
    const w = Number(a.current_weight_kg ?? 0);
    return isActiveHead(a) && Number.isFinite(w) && w > 0 ? sum + w : sum;
  }, 0);
}

/**
 * UPP code of an animal, or '' when it has none. The single "without UPP" criterion: it needs BOTH a
 * `production_unit_id` and a non-blank `upp_code`. The "sin UPP" badge/warning and `unweightedHeads` share it.
 */
export function uppCodeOf(a: { production_unit_id?: string | null; upp_code?: string | null } | null | undefined): string {
  return (a?.production_unit_id && String(a.upp_code ?? '').trim()) || '';
}

/**
 * Counts active animals (`isActiveHead`) that add $0 to the herd value because their weight is missing, null, NaN or
 * <= 0 (same parsing as `valuedBiomassKg`). `withoutWeightAndUpp` is the subset without UPP (`uppCodeOf` is empty).
 */
export function unweightedHeads(
  list: ReadonlyArray<{
    current_status?: string | null; current_weight_kg?: number | string | null;
    production_unit_id?: string | null; upp_code?: string | null;
  }>
): { withoutWeight: number; withoutWeightAndUpp: number } {
  let withoutWeight = 0;
  let withoutWeightAndUpp = 0;
  for (const a of list) {
    if (!isActiveHead(a)) continue;
    const w = Number(a.current_weight_kg ?? 0);
    if (Number.isFinite(w) && w > 0) continue;
    withoutWeight += 1;
    if (!uppCodeOf(a)) withoutWeightAndUpp += 1;
  }
  return { withoutWeight, withoutWeightAndUpp };
}

/**
 * Aplica el filtro de estado de vida a una lista de cabezas.
 * `ACTIVOS` (default) es la vista viva; `BAJAS` solo venta/mortandad; `TODOS` no filtra.
 */
export function filterByHerdStatus<T extends { current_status?: string | null }>(
  list: readonly T[],
  filter: HerdStatusFilter
): T[] {
  switch (filter) {
    case 'TODOS':
      return [...list];
    case 'BAJAS':
      return list.filter(animal => !isActiveHead(animal));
    case 'ACTIVOS':
    default:
      return list.filter(isActiveHead);
  }
}
