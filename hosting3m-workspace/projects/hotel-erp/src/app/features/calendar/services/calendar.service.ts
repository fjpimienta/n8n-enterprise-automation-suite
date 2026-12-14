import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { environment } from '@env/environment';
import { AdminService } from '@features/admin/services/admin.service';
import { MAX_PAGES, PAGE_LIMIT, fetchAllPages } from '@features/admin/logic/paged-fetch';
import { hasActiveTenant, inTenant } from '@features/booking/logic/tenant-rows';
import { TenantService } from 'core-auth';
import { lastValueFrom } from 'rxjs';
import { TimelineBooking, trimToWindow, windowFilters } from '../logic/timeline';

export type CalendarState = 'idle' | 'loading' | 'ok' | 'no_tenant' | 'error';

/**
 * Reads ONLY the visible window of `hotel_bookings` for the room timeline, in its own signal: it never touches
 * `AdminService.reservations()`. Every request carries `id_company`; every row must carry the active company
 * (fail-closed), and the result is trimmed to the exact window on the client.
 */
@Injectable({ providedIn: 'root' })
export class CalendarService {
  private http = inject(HttpClient);
  private adminService = inject(AdminService);
  private tenantService = inject(TenantService);
  private apiUrl = environment.apiUrl_crud;
  private requestId = 0;

  readonly bookings = signal<TimelineBooking[]>([]);
  readonly state = signal<CalendarState>('idle');
  readonly errorMessage = signal('');
  /** True when a query reached the page ceiling: there may be stays that were not read. */
  readonly truncated = signal(false);

  async load(start: string, days: number): Promise<void> {
    const tenant = this.tenantService.activeTenantId();
    const id = ++this.requestId;
    if (!hasActiveTenant(tenant)) {
      this.bookings.set([]); this.state.set('no_tenant'); return;
    }
    this.state.set('loading'); this.errorMessage.set(''); this.truncated.set(false);
    try {
      let truncated = false;
      const found: TimelineBooking[] = [];
      for (const filters of windowFilters(start, days)) {
        const result = await fetchAllPages<any>(async (offset, limit) => {
          const res: any = await lastValueFrom(this.http.post(`${this.apiUrl}/hotel_bookings`, {
            operation: 'getall', table_name: 'hotel_bookings', filters: { ...filters, id_company: tenant }, limit, offset, sort_by: 'id'
          }, { headers: this.adminService.getAuthHeaders() }));
          if (res?.error === true) throw new Error(res.message || 'Fallo DB: Leer Reservas');
          const raw = res?.data?.data || res?.data || [];
          return Array.isArray(raw) ? raw : [];
        }, { limit: PAGE_LIMIT, maxPages: MAX_PAGES, accept: r => Number(r?.id) > 0 && inTenant(r, tenant) });
        truncated = truncated || result.truncated;
        found.push(...result.rows);
      }
      if (id !== this.requestId) return; // a newer window was requested meanwhile
      // Re-read the tenant: if the session changed while loading, show nothing.
      const rows = trimToWindow(found, this.tenantService.activeTenantId(), start, days);
      this.bookings.set(rows);
      this.truncated.set(truncated);
      this.state.set('ok');
    } catch (e) {
      if (id !== this.requestId) return;
      this.bookings.set([]);
      this.errorMessage.set(e instanceof Error ? e.message : 'No se pudo leer el calendario.');
      this.state.set('error');
    }
  }
}
