import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { lastValueFrom, retry } from 'rxjs'; // 🚀 FIX: Importamos 'retry' de rxjs
import { ApiResponse } from '@core/interfaces/api-response.interface';
import { Company, Guest, Room, User } from '@core/models/hotel.types';
import { environment } from '@env/environment';
import { TenantService } from 'core-auth';
import { throwIfGatewayError } from '@features/finance/logic/gateway-error';
import { hasActiveTenant, inTenant } from '@features/booking/logic/tenant-rows';
import { MAX_PAGES, PAGE_LIMIT, fetchAllPages } from '../logic/paged-fetch';

@Injectable({
  providedIn: 'root',
})
export class AdminService {
  private http = inject(HttpClient);
  private apiUrl_crud = environment.apiUrl_crud;
  private tenantService = inject(TenantService);

  public loadingUsers = signal<boolean>(false);
  public loadingGuests = signal<boolean>(false);
  public loadingCompanies = signal<boolean>(false);
  public loadingReservations = signal<boolean>(false);
  /** True when the last `loadReservations()` failed: `reservations()` may be out of date. */
  public reservationsError = signal<boolean>(false);

  users = signal<User[]>([]);
  guests = signal<Guest[]>([]);
  public reservations = signal<any[]>([]);
  companies = signal<Company[]>([]);
  selectedUser = signal<User | null>(null);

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
    } catch (err) {
      this.reservationsError.set(true);
      console.error('❌ Error cargando reservas (agotó los reintentos):', err);
      alert('El servidor está experimentando un retraso inusual al despertar. Por favor, recarga la página (F5).');
    } finally {
      this.loadingReservations.set(false);
    }
  }

  /* Users */
  public loadUsers(id_company?: number) {
    this.loadingUsers.set(true);
    const payload = {
      entity: 'users',
      table_name: 'users',
      operation: 'getall',
      action: 'list',
      filter: { id_company: id_company }
    };
    this.http.post<ApiResponse<User>>(`${this.apiUrl_crud}/users`, payload, {
      headers: this.getAuthHeaders()
    }).subscribe({
      next: (res) => {
        const data = Array.isArray(res.data) ? res.data : [];

        const validData = data.filter(u => u && u.email && u.email.trim() !== '');

        const sortedUsers = validData.sort((a, b) => {
          return (a.email || '').localeCompare(b.email || '');
        });

        this.users.set(sortedUsers);
        this.loadingUsers.set(false);
      },
      error: (err) => {
        console.error('Error en API:', err);
        this.users.set([]);
        this.loadingUsers.set(false);
      }
    });
  }

  /* Guardar o actualizar usuario */
  public saveUser(user: Partial<User>, operation: 'insert' | 'update', email?: string) {
    const payload = {
      entity: 'users',
      table_name: 'users',
      operation: operation,
      email: email,
      fields: user
    };

    return this.http.post<ApiResponse<User>>(`${this.apiUrl_crud}/users`, payload, {
      headers: this.getAuthHeaders()
    });
  }

  /* Guests */
  public loadGuests(id_company?: number) {
    this.loadingGuests.set(true);

    const payload = {
      entity: 'hotel_guests',
      table_name: 'hotel_guests',
      operation: 'getall',
      action: 'list',
      filter: { id_company: id_company }
    };

    this.http.post<ApiResponse<Guest>>(`${this.apiUrl_crud}/hotel_guests`, payload, {
      headers: this.getAuthHeaders()
    }).subscribe({
      next: (res) => {
        const rawData = Array.isArray(res.data) ? res.data : [];

        const allGuests = rawData.filter(g => g && g.id);

        const sortedGuests = allGuests.sort((a, b) => {
          const nameA = a.full_name || '';
          const nameB = b.full_name || '';
          return nameA.localeCompare(nameB);
        });

        this.guests.set(sortedGuests);
        this.loadingGuests.set(false);
      },
      error: (err) => {
        console.error('Error en API:', err);
        this.guests.set([]);
        this.loadingGuests.set(false);
      }
    });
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

  /* Crea un nuevo huésped envolviendo saveGuest en una Promesa */
  public async createGuest(guest: Partial<Guest>) {
    const res = await lastValueFrom(this.saveGuest(guest, 'insert'));
    throwIfGatewayError(res, 'No se pudo registrar el huésped.');
    return res;
  }

  /* Actualiza un huésped existente */
  public async updateGuest(guest: Partial<Guest>) {
    const res = await lastValueFrom(this.saveGuest(guest, 'update', guest.email));
    throwIfGatewayError(res, 'No se pudo actualizar el huésped.');
    return res;
  }

  /* Guardar o actualizar huésped (Legacy) */
  public saveGuest(guest: Partial<Guest>, operation: 'insert' | 'update', email?: string) {
    let finalDocId = guest.doc_id;
    if (!finalDocId || finalDocId.trim() === '') {
      finalDocId = this.generateInternalId();
    }
    let finalEmail = guest.email;
    if (!finalEmail || finalEmail.trim() === '') {
      finalEmail = this.generateDummyEmail();
    }
    guest.email = finalEmail;
    guest.doc_id = finalDocId;
    const payload = {
      entity: 'hotel_guests',
      table_name: 'hotel_guests',
      operation: operation,
      email: email,
      fields: guest
    };
    return this.http.post<ApiResponse<Guest>>(`${this.apiUrl_crud}/hotel_guests`, payload, {
      headers: this.getAuthHeaders()
    });
  }

}