import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { environment } from '@env/environment';
import { AuthService, TenantService } from 'core-auth';
import { lastValueFrom } from 'rxjs';
import { crudV6Url } from '../logic/crud-v6-url';
import { CompanyMember, MemberForm, memberUpdateFields, normalizeEmail, readAccessResult, readMembers } from '../logic/member-access';

/**
 * Staff of the active company and their access to the system. It is the only part of the hotel that uses `crud/v6`: reads the
 * `company_members` view and writes only through `sp_access_*`, never on `users` or `user_companies`. The gateway checks the
 * membership of the caller in the company of `x-tenant-id` and takes the actor from the token.
 */
@Injectable({ providedIn: 'root' })
export class MemberService {
  private readonly http = inject(HttpClient);
  private readonly tenant = inject(TenantService);
  private readonly auth = inject(AuthService);
  private readonly base = crudV6Url(environment);

  readonly members = signal<CompanyMember[]>([]);
  readonly loading = signal(false);
  readonly error = signal('');

  currentEmail(): string {
    const user = this.auth.currentUser() as { user?: string; email?: string } | null;
    return normalizeEmail(user?.user || user?.email);
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.error.set('');
    try {
      const company = this.company();
      const rows = readMembers(await this.post('company_members', { operation: 'getall', filters: { id_company: company } }), company);
      // The company may have changed while the request was in flight.
      if (this.tenant.activeTenantId() === company) this.members.set(rows);
    } catch (e) {
      this.members.set([]);
      this.error.set(this.message(e, 'No se pudo cargar el personal.'));
    } finally {
      this.loading.set(false);
    }
  }

  /** Returns true when a new account was created, false when the person already had one (name and password are kept). */
  async add(form: MemberForm): Promise<boolean> {
    const data = await this.call('access_add_user', {
      email: normalizeEmail(form.email), names: form.names.trim(), lastname: form.lastname.trim(), phone: form.phone.trim(),
      role: form.role, password: form.password
    });
    return data['created_account'] !== false;
  }

  async update(form: MemberForm, member: CompanyMember): Promise<void> {
    await this.call('access_update_member', memberUpdateFields(form, member, this.currentEmail()));
  }

  /** Gives or removes the access to this company. Nothing is deleted. */
  async setActive(member: CompanyMember, active: boolean): Promise<void> {
    await this.call('access_set_active', { email: member.email, is_active: active });
  }

  private async call(model: string, fields: Record<string, unknown>): Promise<Record<string, unknown>> {
    try {
      return readAccessResult(await this.post(model, { operation: 'call_sp', fields }));
    } catch (e) {
      throw new Error(this.message(e, 'No se pudo guardar el cambio. Revisa la conexión e intenta de nuevo.'));
    }
  }

  private company(): number {
    const id = Number(this.tenant.activeTenantId());
    if (!Number.isInteger(id) || id <= 0) throw new Error('No hay una empresa activa. Cierra sesión e ingresa de nuevo.');
    return id;
  }

  private post(model: string, body: object): Promise<unknown> {
    const company = this.company();
    if (!this.base) throw new Error('La administración de personal no está configurada en este servidor.');
    return lastValueFrom(this.http.post(`${this.base}/${model}`, { entity: model, ...body }, { headers: { 'x-tenant-id': String(company) } }));
  }

  private message(e: unknown, fallback: string): string {
    if (e instanceof HttpErrorResponse) {
      const text = e.error?.message;
      if (typeof text === 'string' && text.trim()) return text.trim();
      if (e.status === 401) return 'El servidor no aceptó tu sesión. Cierra sesión e ingresa de nuevo.';
      return `${fallback} ${e.status ? `(código ${e.status})` : '(sin respuesta del servidor)'}`;
    }
    return e instanceof Error && e.message ? e.message : fallback;
  }
}
