import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService, TenantService } from 'core-auth';
import { crudV6Url } from '../logic/crud-v6-url';
import { CompanyMember, EMPTY_MEMBER_FORM, UNCONFIRMED_MESSAGE, canEditProfile, memberFormError, memberUpdateFields, roleLabel } from '../logic/member-access';
import { MemberService } from './member.service';

const member = (o: Partial<CompanyMember> = {}): CompanyMember =>
  ({ id_company: 1, email: 'ana@example.test', names: 'Ana', lastname: null, phone: null, role: 'EDITOR', is_active: true, profile_managed_here: true, ...o });
const form = (o = {}) => ({ ...EMPTY_MEMBER_FORM, email: ' Ana@Example.test ', names: ' Ana ', password: '12345678', ...o });

describe('member access rules', () => {
  it('derives crud/v6 only from a known crud/v5 URL', () => {
    const v6 = 'https://x.test/webhook/586606bc-e1df-4c02-bf37-10e0a87d4bfd/crud/v6';
    // The v5 webhook id must not survive: under it n8n has no crud/v6 route.
    expect(crudV6Url({ apiUrl_crud: 'https://x.test/webhook/11111111-aaaa-4bbb-8ccc-222222222222/crud/v5' })).toBe(v6);
    expect(crudV6Url({ apiUrl_crud: 'https://x.test/webhook/crud/v5/' })).toBe(v6);
    expect(crudV6Url({ apiUrl_crud: 'https://x.test/crud' })).toBe('');
    expect(crudV6Url({ apiUrl_crud: 'https://x.test/crud', apiUrl_crud_v6: 'https://y.test/v6/' })).toBe('https://y.test/v6');
  });

  it('validates a new person and an edit', () => {
    expect(memberFormError(form(), null, '')).toBe('');
    expect(memberFormError(form({ email: 'ana' }), null, '')).toContain('correo');
    expect(memberFormError(form({ names: ' ' }), null, '')).toContain('nombre');
    expect(memberFormError(form({ password: '1234567' }), null, '')).toContain('8 caracteres');
    expect(memberFormError(form({ password: '' }), member(), '')).toBe('');
    expect(memberFormError(form({ role: 'OWNER' }), member(), '')).toContain('rol');
  });

  it('never sends the profile of someone who also belongs to another company, except oneself', () => {
    const shared = member({ profile_managed_here: false });
    expect(memberUpdateFields(form({ role: 'ADMIN' }), shared, 'boss@example.test'))
      .toEqual({ email: 'ana@example.test', names: null, lastname: null, phone: null, role: 'ADMIN', password: '' });
    expect(canEditProfile(shared, 'ANA@example.test')).toBe(true);
    expect(roleLabel('editor')).toBe('Recepcionista');
  });
});

describe('MemberService', () => {
  let http: HttpTestingController;
  let service: MemberService;
  let company: number | null;

  beforeEach(() => {
    company = 1;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: TenantService, useValue: { activeTenantId: () => company } },
        { provide: AuthService, useValue: { currentUser: () => ({ user: 'boss@example.test' }) } }
      ]
    });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(MemberService);
    (service as any).base = 'https://x.test/crud/v6';
  });

  afterEach(() => http.verify());

  it('lists only the members of the active company', async () => {
    const p = service.load();
    const req = http.expectOne('https://x.test/crud/v6/company_members');
    expect(req.request.headers.get('x-tenant-id')).toBe('1');
    req.flush({ error: false, data: [member(), member({ id_company: 2, email: 'other@example.test' }), {}] });
    await p;
    expect(service.members().map(m => m.email)).toEqual(['ana@example.test']);
    expect(service.error()).toBe('');
  });

  it('shows an error, never an empty list, when the read fails or comes empty', async () => {
    for (const body of [null, { error: true, message: 'Prohibido' }]) {
      const p = service.load();
      http.expectOne(() => true).flush(body);
      await p;
      expect(service.error()).not.toBe('');
    }
    expect(service.error()).toBe('Prohibido');
  });

  it('adds a person through sp_access_add_user, without sending an actor', async () => {
    const p = service.add(form());
    const req = http.expectOne('https://x.test/crud/v6/access_add_user');
    expect(req.request.body).toEqual({
      entity: 'access_add_user', operation: 'call_sp',
      fields: { email: 'ana@example.test', names: 'Ana', lastname: '', phone: '', role: 'EDITOR', password: '12345678' }
    });
    req.flush({ error: false, data: { success: true, created_account: false } });
    expect(await p).toBe(false);
  });

  it('rejects what the server did not confirm and shows its message', async () => {
    let check = expect(service.setActive(member(), false)).rejects.toThrow(UNCONFIRMED_MESSAGE);
    http.expectOne(() => true).flush(null);
    await check;
    check = expect(service.add(form())).rejects.toThrow('Esta persona ya pertenece a la empresa');
    http.expectOne(() => true).flush({ error: true, message: 'Esta persona ya pertenece a la empresa' });
    await check;
    check = expect(service.setActive(member(), false)).rejects.toThrow('No perteneces');
    http.expectOne(() => true).flush({ error: true, message: 'No perteneces' }, { status: 403, statusText: 'Forbidden' });
    await check;
  });

  it('tells an expired session and an unreachable server apart', async () => {
    let p = service.load();
    http.expectOne(() => true).flush({ mensaje: 'Acceso denegado' }, { status: 401, statusText: 'Unauthorized' });
    await p;
    expect(service.error()).toContain('no aceptó tu sesión');
    p = service.load();
    http.expectOne(() => true).error(new ProgressEvent('error'));
    await p;
    expect(service.error()).toContain('sin respuesta del servidor');
  });

  it('sends nothing without an active company', async () => {
    company = null;
    await expect(service.add(form())).rejects.toThrow('empresa activa');
    http.expectNone(() => true);
  });
});
