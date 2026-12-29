import { Injectable, inject } from '@angular/core';
import { SessionScope, TenantService } from 'core-auth';
import { CattleApiService } from '@core/services/cattle-api.service';
import { OfflineSessionService, isSameScope } from '@core/services/offline-session.service';
import { OfflineStoreService } from '@core/services/offline-store.service';
import { AgriApiService } from '@features/agriculture/services/agri-api.service';
import { PalmCopyService } from '@features/agriculture/services/palm-copy.service';
import { isPalmDomain } from '@shared/utils/business-domain.util';
import { isNetworkFailure } from '@shared/utils/network-failure.util';
import { sanitizeLivestockForOffline, snapshotMatchesTenant } from '@shared/utils/offline-livestock.util';

export interface OfflineCopyInfo {
  savedAt: string;
  /** What the copy holds, e.g. "120 animales". */
  summary: string;
}

export type DownloadResult = { ok: true } | { ok: false; message: string };

/** Downloads the active company's field data to the device before leaving without signal (#1087, phase 3). */
@Injectable({ providedIn: 'root' })
export class OfflinePrepareService {
  private readonly tenants = inject(TenantService);
  private readonly session = inject(OfflineSessionService);
  private readonly store = inject(OfflineStoreService);
  private readonly cattle = inject(CattleApiService);
  private readonly palm = inject(AgriApiService);
  private readonly palmCopy = inject(PalmCopyService);

  async copyInfo(): Promise<OfflineCopyInfo | null> {
    const scope = this.session.readScope();
    if (!scope) return null;
    if (isPalmDomain(this.tenants.activeTenant())) {
      const copy = await this.palmCopy.read();
      return copy && {
        savedAt: copy.savedAt,
        summary: `${copy.data.plantations.length} plantación(es), ${copy.data.lotSummaries.length} lote(s) y ${copy.data.rows.length} fila(s)`
          + (copy.data.expenseCategories ? `; ${copy.data.expenseCategories.length} categoría(s) de gasto` : ''),
      };
    }
    const copy = await this.store.get<unknown>('livestock');
    if (!copy || !snapshotMatchesTenant(copy.data, scope.id_company)) return null;
    return { savedAt: copy.savedAt, summary: `${copy.data.length} animal(es)` };
  }

  /** Complete or nothing: a list that could not be read whole is not saved, and the previous copy stays. */
  async download(): Promise<DownloadResult> {
    const scope = this.session.readScope();
    if (!scope || !this.session.graceEnabled || this.session.readState() !== 'valid') {
      return { ok: false, message: 'Inicia sesión otra vez para descargar los datos.' };
    }
    try {
      const saved = isPalmDomain(this.tenants.activeTenant())
        ? await this.palmCopy.save(await this.palm.getStructure(), scope)
        : await this.saveLivestock(await this.cattle.getAllLivestock(), scope);
      if (!isSameScope(scope, this.session.readScope())) {
        return { ok: false, message: 'Cambió la empresa durante la descarga. Vuelve a intentarlo.' };
      }
      return saved ? { ok: true } : { ok: false, message: 'Este dispositivo no pudo guardar los datos.' };
    } catch (error) {
      if (isNetworkFailure(error)) return { ok: false, message: 'Se perdió la conexión. Vuelve a intentarlo con mejor señal.' };
      return { ok: false, message: (error as Error)?.message || 'No se pudieron descargar los datos.' };
    }
  }

  private async saveLivestock(rows: unknown[], scope: SessionScope): Promise<boolean> {
    if (!snapshotMatchesTenant(rows, scope.id_company)) return false;
    return this.store.put('livestock', sanitizeLivestockForOffline(rows), scope);
  }
}
