import type { ExpenseInput } from '@core/models/agri-expense.model';
import { blankToNull } from '@features/agriculture/utils/agri.util';
import { buildExpenseFields } from '@features/agriculture/utils/expense.util';
import { CaptureDraft, CensusCaptureInput } from '../models/capture.model';

/** Call only after `validateCensus` returned null. */
export function censusDraft(input: CensusCaptureInput, title: string): CaptureDraft {
  return {
    kind: 'PALM_CENSUS', input, title,
    payload: {
      row_id: input.rowId,
      alive_plants: Number(input.alive),
      base_alive: input.baseAlive,
      reason: input.reason,
      census_date: input.censusDate,
      notes: blankToNull(input.notes),
      planting_positions: input.positions,
    },
  };
}

/** Call only after `validateExpenseInput` returned null. */
export function expenseDraft(input: ExpenseInput, title: string): CaptureDraft {
  return { kind: 'PALM_EXPENSE', input, title, payload: buildExpenseFields(input) };
}

/** "Fertilizante · Norte · Lote L1": what the user needs to recognize the record without the catalogs. */
export function expenseTitle(
  input: ExpenseInput,
  categories: readonly { id: string; name: string }[],
  plantations: readonly { id: string; name: string }[],
  lots: readonly { id: string; code: string }[],
): string {
  const category = categories.find(c => c.id === input.categoryId)?.name ?? 'Gasto';
  if (!input.plantationId) return `${category} · Gasto general`;
  const plantation = plantations.find(p => p.id === input.plantationId)?.name;
  const lot = input.lotId ? lots.find(l => l.id === input.lotId)?.code : null;
  return [category, plantation, lot ? `Lote ${lot}` : null].filter(Boolean).join(' · ');
}
