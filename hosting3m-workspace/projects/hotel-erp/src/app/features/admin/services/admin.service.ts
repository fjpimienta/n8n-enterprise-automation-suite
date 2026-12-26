import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { lastValueFrom, retry } from 'rxjs'; // 🚀 FIX: Importamos 'retry' de rxjs
import { ApiResponse } from '@core/interfaces/api-response.interface';
import { Company, Guest, Room } from '@core/models/hotel.types';
import { environment } from '@env/environment';
import { TenantService } from 'core-auth';
import { assertWritten } from '@features/finance/logic/gateway-error';
import { hasActiveTenant, inTenant } from '@features/booking/logic/tenant-rows';
import { realDoc, realEmail } from '../logic/guest-directory';
import { MAX_PAGES, PAGE_LIMIT, fetchAllPages } from '../logic/paged-fetch';

@Injectable({
  providedIn: 'root',
})
export class AdminService {
  private http = inject(HttpClient);
  private apiUrl_crud = environment.apiUrl_crud;
  private tenantService = inject(TenantService);

  public loadingGuests = signal<boolean>(false);
  public loadingCompanies = signal<boolean>(false);
  public loadingReservations = signal<boolean>(false);
  /** True when the last `loadReservations()` failed: `reservations()` may be out of date. */
  public reservationsError = signal<boolean>(false);
  /** When `reservations()` was last read successfully; a failed reload keeps the previous rows and this time. */
  public reservationsLoadedAt = signal<Date | null>(null);

  guests = signal<Guest[]>([]);
  /** True when the last `loadGuests()` failed: `guests()` may be out of date. */
  public guestsError = signal<boolean>(false);
  /** Guest picked in the directory for a new reservation; the reservation form takes it and clears it. */
  public guestToBook = signal<Guest | null>(null);
  public reservations = signal<any[]>([]);
  companies = signal<Company[]>([]);

  /* Headers con token de autenticación */
  private getHeaders() {
    return new HttpHeaders({ 'Authorization': `Bearer ${localStorage.getItem('authToken')}` });
  }

  /* Método para obtener los headers con el token de autenticación */
  public getAuthHeaders() {
    const authToken = localStorage.getItem('authToken');
    return new HttpHeaders({
      'Authorization': `Bearer ${authToken}`
    });
  }

  /* Companies */
  public loadCompanies() {
    this.loadingCompanies.set(true);
    const payload = {
      entity: 'companys',
      table_name: 'companys',
      operation: 'getall',
      action: 'list',
      filters: {}
    };
    this.http.post<ApiResponse<Company>>(`${this.apiUrl_crud}/companys`, payload, {
      headers: this.getAuthHeaders()
    }).subscribe({
      next: (res) => {
        const data = res.data || [];
        const sortedCompanies = data.sort((a, b) => {
          return String(a.id_company).localeCompare(String(b.id_company), undefined, { numeric: true });
        });
        this.companies.set(sortedCompanies);
        this.loadingCompanies.set(false);
      },
      error: (err) => {
        console.error('Error en API:', err);
        this.companies.set([]);
        this.loadingCompanies.set(false)
      }
    });
  }

  /* Reservations */
  /**
   * Loads EVERY reservation of the active company, page by page (limit 2000, offset, stable sort by id), because the
   * gateway answers at most one page and would silently drop the oldest-created rows. Rows that are not real
   * (the `[{}]` empty marker) or that do not carry the active company are dropped (fail-closed). The list is replaced
   * only when all pages were read: a failed page keeps the previous list and warns.
   */
  public async loadReservations(): Promise<void> {
    const tenant = this.tenantService.activeTenantId();
    if (!hasActiveTenant(tenant)) {
      this.reservations.set([]);
      this.reservationsLoadedAt.set(null);
      this.reservationsError.set(false);
      this.loadingReservations.set(false);
      return;
    }
    this.loadingReservations.set(true);

    const readPage = async (offset: number, limit: number): Promise<any[]> => {
      const payload = {
        entity: 'hotel_bookings',
        table_name: 'hotel_bookings',
        operation: 'getall',
        action: 'list',
        filters: { id_company: tenant },
        limit,
        offset,
        sort_by: 'id'
      };
      const res: any = await lastValueFrom(
        this.http.post<ApiResponse<any>>(`${this.apiUrl_crud}/hotel_bookings`, payload, { headers: this.getAuthHeaders() })
          // Up to 5 attempts, 4 s apart: gives n8n time to wake up.
          .pipe(retry({ count: 5, delay: 4000 }))
      );
      if (res?.error === true) throw new Error(res.message || 'Fallo DB: Leer Reservas');
      // The data may arrive nested, depending on how n8n answers.
      const raw = res?.data?.data || res?.data || res;
      // A failed n8n run answers 200 with an empty body: that is an error, not "no reservations" (which comes as [{}]).
      if (!Array.isArray(raw)) throw new Error('Respuesta vacía del servidor: Leer Reservas');
      return raw;
    };

    try {
      const result = await fetchAllPages<any>(readPage, {
        accept: row => !!row && typeof row === 'object' && Number(row.id) > 0 && inTenant(row, tenant)
      });
      if (result.truncated) {
        console.warn(`[hotel-erp] Reservas: se alcanzó el tope de ${MAX_PAGES} páginas de ${PAGE_LIMIT} filas; puede haber reservas sin cargar.`);
      }
      this.reservations.set(result.rows);
      this.reservationsError.set(false);
      this.reservationsLoadedAt.set(new Date());
    } catch (err) {
      this.reservationsError.set(true);
      console.error('❌ Error cargando reservas (agotó los reintentos):', err);
      alert('El servidor está experimentando un retraso inusual al despertar. Por favor, recarga la página (F5).');
    } finally {
      this.loadingReservations.set(false);
    }
  }

  /* Guests */
  /**
   * Loads EVERY guest of the active company, page by page, sorted by name. Rows without id or of another company are
   * dropped (fail-closed). A failed read keeps the previous list and sets `guestsError`; it never looks like "no guests".
   */
  public async loadGuests(): Promise<void> {
    const tenant = this.tenantService.activeTenantId();
    if (!hasActiveTenant(tenant)) {
      this.guests.set([]);
      this.guestsError.set(false);
      return;
    }
    this.loadingGuests.set(true);
    try {
      const { rows } = await fetchAllPages<Guest>(async (offset, limit) => {
        const res: any = await lastValueFrom(this.http.post<ApiResponse<Guest>>(`${this.apiUrl_crud}/hotel_guests`, {
          entity: 'hotel_guests', table_name: 'hotel_guests', operation: 'getall', action: 'list',
          filters: { id_company: tenant }, limit, offset, sort_by: 'id'
        }, { headers: this.getAuthHeaders() }));
        assertWritten(res, 'No se pudieron leer los huéspedes.');
        if (!Array.isArray(res.data)) throw new Error('Respuesta vacía del servidor: Leer Huéspedes');
        return res.data;
      }, { accept: g => Number(g?.id) > 0 && inTenant(g, tenant) });
      const name = (g: Guest) => (g.full_name ?? '').trim();
      this.guests.set(rows.sort((a, b) => name(a).localeCompare(name(b), 'es')));
      this.guestsError.set(false);
    } catch (err) {
      console.error('Error cargando huéspedes:', err);
      this.guestsError.set(true);
    } finally {
      this.loadingGuests.set(false);
    }
  }

  checkPossibleDuplicate(fullName: string) {
    const payload = {
      operation: 'getall',
      table_name: 'hotel_guests',
      filters: {
        full_name: fullName
      }
    };
    const data = this.http.post<ApiResponse<any>>(`${this.apiUrl_crud}/hotel_guests`, payload, {
      headers: this.getAuthHeaders()
    });
    return data;
  }

  /* Guarda los cambios de un huésped (nuevo o editado) */
  /* Genera un ID interno único si no hay documento */
  public generateInternalId(): string {
    return `INT-${Date.now()}`;
  }

  /* Genera un email ficticio único si es necesario */
  public generateDummyEmail(): string {
    return `no-email-${Date.now()}@hosting3m.com`;
  }

  /**
   * Guarda o actualiza un huésped realizando validaciones de duplicados y normalización de datos.
   * @param guest Datos del huésped.
   * @param selectedGuest Huésped seleccionado previamente (si es edición).
   */
  public async saveGuestWithValidation(guest: Partial<Guest>, selectedGuest?: Guest | null): Promise<ApiResponse<Guest>> {
    const currentName = guest.full_name || '';
    const operation = selectedGuest ? 'update' : 'insert';

    // 1. Validación de Duplicados (Solo para nuevos registros)
    if (!selectedGuest) {
      const duplicates = await lastValueFrom(this.checkPossibleDuplicate(currentName));
      if (duplicates.data && duplicates.data.length > 0) {
        const confirm = window.confirm(
          `⚠️ Encontramos ${duplicates.data.length} persona(s) con el nombre "${currentName}".\n\n` +
          `¿Estás SEGURO que es una persona diferente?\n` +
          `(Acepta para crear uno NUEVO, Cancela para revisar los existentes)`
        );
        if (!confirm) {
          throw new Error('OPERACION_CANCELADA_POR_DUPLICADO');
        }
      }
    }

    // 2. Normalización de DOC_ID
    let finalDocId = guest.doc_id;
    if (!finalDocId || finalDocId.trim() === '') {
      if (selectedGuest && selectedGuest.doc_id && selectedGuest.doc_id.startsWith('INT-')) {
        finalDocId = selectedGuest.doc_id;
      } else {
        finalDocId = this.generateInternalId();
      }
    }

    // 3. Normalización de EMAIL
    let finalEmail = guest.email;
    if (!finalEmail || finalEmail.trim() === '') {
      if (selectedGuest && selectedGuest.email && selectedGuest.email.includes('no-email-')) {
        finalEmail = selectedGuest.email;
      } else {
        finalEmail = this.generateDummyEmail();
      }
    }

    const guestPayload = {
      ...guest,
      doc_id: finalDocId,
      email: finalEmail
    };

    const payload = {
      entity: 'hotel_guests',
      table_name: 'hotel_guests',
      operation: operation,
      fields: guestPayload
    };

    return await lastValueFrom(
      this.http.post<ApiResponse<Guest>>(`${this.apiUrl_crud}/hotel_guests`, payload, {
        headers: this.getAuthHeaders()
      })
    );
  }

  /** Registers a guest; missing e-mail and document get their internal placeholder. */
  public async createGuest(guest: Partial<Guest>) {
    const res = await this.postGuest('insert', this.guestFields(guest));
    assertWritten(res, 'No se pudo registrar el huésped.');
    return res;
  }

  /** Saves the editable data of a guest. Placeholders of the stored record are kept when the field stays empty. */
  public async updateGuest(guest: Partial<Guest>, stored: Partial<Guest> = {}) {
    if (!(Number(guest.id) > 0)) throw new Error('El huésped no tiene un identificador válido.');
    const res = await this.postGuest('update', this.guestFields(guest, stored), guest.id);
    assertWritten(res, 'No se pudo actualizar el huésped.');
    return res;
  }

  private guestFields(guest: Partial<Guest>, stored: Partial<Guest> = {}): Partial<Guest> {
    const text = (v: unknown) => String(v ?? '').trim();
    const placeholder = (value: unknown, real: (v: unknown) => string) => (value && !real(value) ? String(value) : '');
    return {
      full_name: text(guest.full_name).replace(/\s+/g, ' '),
      phone: text(guest.phone),
      email: realEmail(guest.email) || placeholder(stored.email, realEmail) || this.generateDummyEmail(),
      doc_id: realDoc(guest.doc_id) || placeholder(stored.doc_id, realDoc) || this.generateInternalId(),
      city: text(guest.city), state: text(guest.state), country: text(guest.country), notes: text(guest.notes),
      vip_status: guest.vip_status === true, requires_invoice: guest.requires_invoice === true
    };
  }

  private postGuest(operation: 'insert' | 'update', fields: Partial<Guest>, id?: number): Promise<any> {
    return lastValueFrom(this.http.post<ApiResponse<Guest>>(`${this.apiUrl_crud}/hotel_guests`, {
      entity: 'hotel_guests', table_name: 'hotel_guests', operation, ...(id ? { id } : {}), fields
    }, { headers: this.getAuthHeaders() }));
  }

}
