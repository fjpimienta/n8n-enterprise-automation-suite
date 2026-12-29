import { Injectable, inject } from '@angular/core';
import { SessionScope } from 'core-auth';
import { AgriRow, LotSummary, Plantation, PlantationSummary } from '@core/models/agri.model';
import { ExpenseCategory, ExpenseUnit } from '@core/models/agri-expense.model';
import { OfflineSessionService } from '@core/services/offline-session.service';
import { OfflineStoreService } from '@core/services/offline-store.service';

/** Field structure of one palm company: no money, no free text and no names of third parties. */
export interface PalmStructure {
  plantations: Plantation[];
  plantationSummaries: PlantationSummary[];
  lotSummaries: LotSummary[];
  rows: AgriRow[];
  /** Only for roles that capture expenses. Copies made before this existed do not have them. */
  expenseCategories?: ExpenseCategory[];
  expenseUnits?: ExpenseUnit[];
}

const PARTS = ['plantations', 'plantationSummaries', 'lotSummaries', 'rows'] as const;

/** Notes, lessors and coordinates never reach the device. */
export function sanitizePalmStructure(data: PalmStructure): PalmStructure {
  return {
    plantations: data.plantations.map(p => ({ ...p, notes: null, lessorName: null, latitude: null, longitude: null })),
    plantationSummaries: data.plantationSummaries,
    lotSummaries: data.lotSummaries.map(l => ({ ...l, effectiveLessorName: null })),
    rows: data.rows.map(r => ({ ...r, notes: null })),
    ...(data.expenseCategories && data.expenseUnits ? { expenseCategories: data.expenseCategories, expenseUnits: data.expenseUnits } : {}),
  };
}

/** True only when the copy has its lists and EVERY record belongs to the company. */
export function palmStructureMatchesTenant(data: unknown, idCompany: number): data is PalmStructure {
  if (!data || typeof data !== 'object') return false;
  const copy = data as Record<string, unknown>;
  const parts = copy['expenseCategories'] === undefined ? PARTS : [...PARTS, 'expenseCategories'];
  return parts.every(part => {
    const list = copy[part];
    return Array.isArray(list) && list.every(item => (item as { idCompany?: unknown } | null)?.idCompany === idCompany);
  });
}

/** Palm structure saved on the device (#1087, phase 3). Works only where the offline window is on for the active company. */
@Injectable({ providedIn: 'root' })
export class PalmCopyService {
  private readonly store = inject(OfflineStoreService);
  private readonly session = inject(OfflineSessionService);

  get enabled(): boolean {
    return this.session.graceEnabled;
  }

  /** `scope` is the one the data was requested for (see `OfflineStoreService.put`). */
  async save(data: PalmStructure, scope: SessionScope): Promise<boolean> {
    if (!this.enabled || !palmStructureMatchesTenant(data, scope.id_company)) return false;
    return this.store.put('palm', sanitizePalmStructure(data), scope);
  }

  async read(): Promise<{ data: PalmStructure; savedAt: string } | null> {
    if (!this.enabled) return null;
    const scope = this.session.readScope();
    const snapshot = await this.store.get<unknown>('palm');
    if (!scope || !snapshot || !palmStructureMatchesTenant(snapshot.data, scope.id_company)) return null;
    return { data: snapshot.data, savedAt: snapshot.savedAt };
  }
}
