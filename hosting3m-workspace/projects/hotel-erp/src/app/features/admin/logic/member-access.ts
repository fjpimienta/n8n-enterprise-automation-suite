/**
 * Staff access rules of the hotel, as seen by the browser. The database functions `sp_access_*` (migration 073, shared with
 * agro-erp) are the source of truth and reject anything else; this file only shapes the form and reads the answers.
 * Pure: no Angular, no HTTP.
 */
export type MemberRole = 'ADMIN' | 'EDITOR' | 'CUSTOMER';

/** Row of `vw_company_members`. It never carries the password. */
export interface CompanyMember {
  id_company: number;
  email: string;
  names: string;
  lastname: string | null;
  phone: string | null;
  role: MemberRole | 'OWNER';
  /** Access to THIS company. */
  is_active: boolean;
  /** False when the person also belongs to another company: name, phone and password are read-only here. */
  profile_managed_here: boolean;
}

export interface MemberForm {
  email: string;
  names: string;
  lastname: string;
  phone: string;
  role: string;
  password: string;
}

export const EMPTY_MEMBER_FORM: Readonly<MemberForm> = { email: '', names: '', lastname: '', phone: '', role: 'EDITOR', password: '' };

const ROLE_LABELS: Readonly<Record<string, string>> = {
  ADMIN: 'Administrador', EDITOR: 'Recepcionista', CUSTOMER: 'Solo consulta', OWNER: 'Propietario'
};

/** Roles the hotel offers. `CUSTOMER` has no action in this app, so it is only shown for someone who already has it. */
export const ASSIGNABLE_ROLES: readonly { value: MemberRole; label: string; hint: string }[] = [
  { value: 'EDITOR', label: 'Recepcionista', hint: 'Reservas, check-in, check-out, cobros y limpieza.' },
  { value: 'ADMIN', label: 'Administrador', hint: 'Todo lo anterior, más finanzas, personal y cierres.' }
];

export const MIN_PASSWORD_LENGTH = 8;
export const UNCONFIRMED_MESSAGE = 'El servidor no confirmó la operación. Actualiza la lista antes de intentar de nuevo.';

export function roleLabel(role: unknown): string {
  const key = String(role ?? '').trim().toUpperCase();
  return ROLE_LABELS[key] ?? 'Sin rol';
}

/** Same normalization as `fn_normalize_email`. The login compares the exact text, so the account is always lower-case. */
export function normalizeEmail(raw: unknown): string {
  return String(raw ?? '').trim().toLowerCase();
}

/** Same pattern as `fn_is_valid_email`. */
const EMAIL_PATTERN = /^[a-z0-9._%+-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/;

export function isSelf(member: CompanyMember | null, currentEmail: unknown): boolean {
  const mine = normalizeEmail(currentEmail);
  return !!member && mine !== '' && normalizeEmail(member.email) === mine;
}

/** Name, phone and password: for a new person, for someone who belongs only to this company, or for oneself. */
export function canEditProfile(member: CompanyMember | null, currentEmail: unknown): boolean {
  return !member || member.profile_managed_here === true || isSelf(member, currentEmail);
}

/** First problem of the form, or '' when it can be sent. */
export function memberFormError(form: MemberForm, member: CompanyMember | null, currentEmail: unknown): string {
  const email = normalizeEmail(form.email);
  if (!member && (email.length > 255 || !EMAIL_PATTERN.test(email))) return 'Escribe un correo válido.';
  if (!['ADMIN', 'EDITOR', 'CUSTOMER'].includes(form.role)) return 'Selecciona un rol.';
  if (!canEditProfile(member, currentEmail)) return '';
  if (!form.names.trim()) return 'El nombre es obligatorio.';
  if (!member && form.password.length < MIN_PASSWORD_LENGTH) return `La contraseña inicial debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  if (member && form.password !== '' && form.password.length < MIN_PASSWORD_LENGTH) return `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  return '';
}

/** Fields of `sp_access_update_member`: null keeps the current value, an empty password keeps the current one. */
export function memberUpdateFields(form: MemberForm, member: CompanyMember, currentEmail: unknown) {
  const editable = canEditProfile(member, currentEmail);
  return {
    email: member.email,
    names: editable ? form.names.trim() : null,
    lastname: editable ? form.lastname.trim() : null,
    phone: editable ? form.phone.trim() : null,
    role: form.role,
    password: editable ? form.password : ''
  };
}

/**
 * Reads the answer of a `sp_access_*` call. Only `error: false` with `data.success: true` is a success: an empty body or any
 * other shape is a failure, because a failed gateway run answers HTTP 200.
 */
export function readAccessResult(res: any): Record<string, unknown> {
  if (res?.error === false && res?.data?.success === true) return res.data;
  const message = res?.error === true && typeof res.message === 'string' ? res.message.trim() : '';
  throw new Error(message || UNCONFIRMED_MESSAGE);
}

/** Members of `companyId` in a `company_members` answer. Rows of any other company are dropped. */
export function readMembers(res: any, companyId: number): CompanyMember[] {
  if (res?.error !== false || !Array.isArray(res.data)) {
    throw new Error((res?.error === true && typeof res.message === 'string' && res.message.trim()) || 'El servidor no devolvió la lista del personal.');
  }
  return (res.data as CompanyMember[])
    .filter(m => !!m?.email && Number(m.id_company) === companyId)
    .sort((a, b) => Number(b.is_active) - Number(a.is_active) || (a.names || a.email).localeCompare(b.names || b.email, 'es'));
}

/**
 * n8n publishes a webhook with a parameter in its path under its own id: `/webhook/<id>/crud/v6/:model`. This is the id of `v6/CRUD`
 * (`workflows/06-dynamic-crud-engine/v6/v6-crud.json`). It identifies a public route; it is not a secret.
 */
const V6_WEBHOOK_ID = '586606bc-e1df-4c02-bf37-10e0a87d4bfd';

/**
 * Base URL of `crud/v6`. The deployment file only has the `crud/v5` one, so it is derived from it, replacing the version AND the
 * webhook id (each workflow has its own). An explicit `apiUrl_crud_v6` wins. Returns '' when it cannot be known: the screen then says
 * so instead of calling the wrong gateway.
 */
export function crudV6Url(env: { apiUrl_crud: string; apiUrl_crud_v6?: string }): string {
  if (env.apiUrl_crud_v6) return env.apiUrl_crud_v6.replace(/\/+$/, '');
  const v5 = /\/webhook\/(?:[^/]+\/)?crud\/v5\/*$/;
  return v5.test(env.apiUrl_crud) ? env.apiUrl_crud.replace(v5, `/webhook/${V6_WEBHOOK_ID}/crud/v6`) : '';
}
