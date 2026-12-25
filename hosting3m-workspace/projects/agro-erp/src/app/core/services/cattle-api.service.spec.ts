import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TenantService } from 'core-auth';
import { environment } from '@env/environment';
import { FLOW_ONLY_STATUS_MESSAGE, UNCONFIRMED_BIRTH_MESSAGE, CattleApiService } from './cattle-api.service';
import { LoggerService } from './logger.service';
import { PANEL_LIVESTOCK_STATUSES } from '@features/livestock/models/panel-livestock.model';

const WARNINGS = [
  {
    type: 'no_official_tag', field: 'ear_tag',
    message: 'Sin arete oficial: el animal se registrará con un identificador interno (S/N-…) y NO podrá venderse ni darse de salida hasta que tenga un arete SINIIGA de 10 dígitos.'
  },
  {
    type: 'tb_missing_or_expired', field: 'tb_test_date',
    message: 'Prueba TB no registrada: la venta o salida de este animal se bloqueará hasta registrarla (salvo dictamen de hato libre de la UPP).'
  }
];

describe('CattleApiService.registerLivestockPanel', () => {
  let service: CattleApiService;
  let http: HttpTestingController;
  const url = `${environment.apiUrl_crud}/register_livestock_panel`;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: TenantService, useValue: { activeTenantId: () => '3' } },
        { provide: LoggerService, useValue: { warn: () => {}, error: () => {}, log: () => {} } }
      ]
    });
    service = TestBed.inject(CattleApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function call(input: any, opts: any, reply: any) {
    const p = service.registerLivestockPanel(input, opts);
    const req = http.expectOne(url);
    req.flush(reply);
    return { req, result: p };
  }

  it('posts the exact URL and body for a preview, all values as strings, no tenant or e-mail', async () => {
    const { req, result } = await call(
      { upp: 'UPP1', category: 'VACA', ear_tag: '1234567890', weight_kg: 450, notes: ' x ' },
      undefined,
      { data: { status: 'preview', preview_hash: 'h' } }
    );
    await result;
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      operation: 'call_sp',
      fields: {
        upp: 'UPP1', lot: '', species: '', category: 'VACA', business_model: '', ear_tag: '1234567890',
        fire_number: '', electronic_rfid: '', weight_kg: '450', birth_date: '', origin_upp: '',
        tb_test_date: '', br_test_date: '', notes: 'x',
        confirmed: '', preview_hash: '', force_duplicate: ''
      }
    });
    const f = req.request.body.fields;
    expect('tenant_id' in f || 'actor_email' in f).toBe(false);
    expect('tenant_id' in req.request.body).toBe(false);
    expect(Object.values(f).every(v => typeof v === 'string')).toBe(true);
  });

  it('normalizes the decimal comma and strips spaces in the weight', async () => {
    const { req, result } = await call({ weight_kg: ' 412,5 ' }, {}, { data: { status: 'preview' } });
    await result;
    expect(req.request.body.fields.weight_kg).toBe('412.5');
  });

  it('rejects a non-numeric weight without calling the server', async () => {
    for (const bad of ['abc', '1,234.5', '-5', '12kg']) {
      await expect(service.registerLivestockPanel({ weight_kg: bad })).rejects.toThrow(/peso/i);
    }
    http.expectNone(url);
  });

  it('rejects a confirmation without previewHash', async () => {
    await expect(service.registerLivestockPanel({}, { confirm: true })).rejects.toThrow();
    http.expectNone(url);
  });

  it('sends confirmed true and the hash on confirmation; hash ignored without confirm', async () => {
    const a = await call({}, { confirm: true, previewHash: 'abc' }, { data: { status: 'recorded', livestock_id: '1' } });
    await a.result;
    expect(a.req.request.body.fields.confirmed).toBe('true');
    expect(a.req.request.body.fields.preview_hash).toBe('abc');
    const b = await call({}, { confirm: false, previewHash: 'abc' }, { data: { status: 'preview' } });
    await b.result;
    expect(b.req.request.body.fields.confirmed).toBe('');
    expect(b.req.request.body.fields.preview_hash).toBe('');
  });

  it('sends force_duplicate true only when requested', async () => {
    const a = await call({}, { confirm: true, previewHash: 'h', forceDuplicate: true }, { data: { status: 'recorded' } });
    await a.result;
    expect(a.req.request.body.fields.force_duplicate).toBe('true');
  });

  it('returns every known status typed, warnings included', async () => {
    for (const status of PANEL_LIVESTOCK_STATUSES) {
      const { result } = await call({}, {}, { data: { status, warnings: WARNINGS, message: 'm' } });
      const r = await result;
      expect(r.status).toBe(status);
      expect(r.warnings).toEqual(WARNINGS);
    }
  });

  it('keeps type, field and message of every warning object', async () => {
    const { result } = await call({}, {}, { data: { status: 'preview', warnings: WARNINGS } });
    const warnings = (await result).warnings!;
    expect(warnings.length).toBe(2);
    for (const [i, w] of warnings.entries()) {
      expect(typeof w).toBe('object');
      expect(w.type).toBe(WARNINGS[i].type);
      expect(w.field).toBe(WARNINGS[i].field);
      expect(w.message).toBe(WARNINGS[i].message);
    }
  });

  it('keeps need_info issues intact', async () => {
    const issue = { type: 'ambiguous', field: 'upp', message: 'm', options: ['A', 'B'], code: 'c' };
    const { result } = await call({}, {}, { data: { status: 'need_info', issues: [issue] } });
    expect((await result).issues).toEqual([issue]);
  });

  it('throws on empty response, null data, error=true and unknown status', async () => {
    for (const reply of [null, '', {}, { data: null }, { error: true, message: 'boom', data: { status: 'recorded' } },
                         { data: { status: 'saved' } }, { data: { status: 'recorded' }, error: true }, { data: {} }]) {
      const { result } = await call({}, {}, reply);
      await expect(result).rejects.toThrow();
    }
  });

  it('does not retry on a failed call', async () => {
    const p = service.registerLivestockPanel({}, { confirm: true, previewHash: 'h' });
    http.expectOne(url).flush('x', { status: 500, statusText: 'err' });
    await expect(p).rejects.toBeTruthy();
    http.expectNone(url);
  });
});

describe('CattleApiService.createLivestock (unchanged)', () => {
  it('still inserts directly into cattle_livestock', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: TenantService, useValue: { activeTenantId: () => '3' } },
        { provide: LoggerService, useValue: { warn: () => {}, error: () => {}, log: () => {} } }
      ]
    });
    const service = TestBed.inject(CattleApiService);
    const http = TestBed.inject(HttpTestingController);
    const p = service.createLivestock({ rfid_siniiga: 'X' } as any);
    const req = http.expectOne(`${environment.apiUrl_crud}/cattle_livestock`);
    expect(req.request.body.operation).toBe('insert');
    expect(req.request.body.fields.tenant_id).toBe(3);
    req.flush({ data: [{}] });
    await p.catch(() => {});
    http.verify();
  });
});

describe('CattleApiService.registerBirthPanel', () => {
  let tenant: string | null;
  let service: CattleApiService;
  let http: HttpTestingController;
  const url = `${environment.apiUrl_crud}/register_birth_panel`;
  const input = { damId: 'dam-1', calfSex: 'HEMBRA', birthDate: '2026-12-25', birthWeightKg: '32,5', notes: ' n ' };

  beforeEach(() => {
    tenant = '3';
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: TenantService, useValue: { activeTenantId: () => tenant } },
        { provide: LoggerService, useValue: { warn: () => {}, error: () => {}, log: () => {} } }
      ]
    });
    service = TestBed.inject(CattleApiService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('calls the procedure with strings and no tenant or actor in the body', async () => {
    const p = service.registerBirthPanel(input);
    const req = http.expectOne(url);
    expect(req.request.body).toEqual({ operation: 'call_sp',
      fields: { dam_id: 'dam-1', calf_sex: 'HEMBRA', birth_date: '2026-12-25', birth_weight_kg: '32.5', notes: 'n', force: '' } });
    req.flush({ data: { status: 'recorded', calf_id: 'c1' } });
    expect((await p).calf_id).toBe('c1');
  });

  it('throws the gateway error, and a clear warning when the answer is not a known status', async () => {
    const p = service.registerBirthPanel(input);
    http.expectOne(url).flush({ error: true, message: 'motivo' });
    await expect(p).rejects.toThrow('motivo');
    for (const body of [null, { data: null }, { data: [{}] }, { data: { status: 'x' } }]) {
      const q = service.registerBirthPanel(input);
      http.expectOne(url).flush(body);
      await expect(q).rejects.toThrow(UNCONFIRMED_BIRTH_MESSAGE);
    }
  });

  it('makes no request without an active tenant', async () => {
    tenant = null;
    await expect(service.registerBirthPanel(input)).rejects.toThrow('No hay un rancho activo');
  });
});

describe('CattleApiService tenant check on writes (#1040)', () => {
  const base = environment.apiUrl_crud;
  const NO_TENANT = 'Sesión inválida: No hay un rancho activo.';
  let tenant: string | null;
  let service: CattleApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    tenant = null;
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: TenantService, useValue: { activeTenantId: () => tenant } },
        { provide: LoggerService, useValue: { warn: () => {}, error: () => {}, log: () => {} } }
      ]
    });
    service = TestBed.inject(CattleApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    // Drain requests a failing (old-code) run leaves open so one failure does not cascade.
    http.match(() => true).forEach(r => r.flush({ data: {} }));
    http.verify();
  });

  const cases: { name: string; path: string; body: any; run: () => Promise<any> }[] = [
    { name: 'createHealthLog', path: 'cattle_health_logs',
      body: { operation: 'insert', fields: { livestock_id: 'a1', event_type: 'VACUNA' } },
      run: () => service.createHealthLog({ livestock_id: 'a1', event_type: 'VACUNA' }) },
    { name: 'createWeightLog', path: 'cattle_weight_logs',
      body: { operation: 'insert', fields: { livestock_id: 'a1', weight_kg: 410 } },
      run: () => service.createWeightLog({ livestock_id: 'a1', weight_kg: 410 }) },
    { name: 'updateLivestock', path: 'cattle_livestock',
      body: { operation: 'update', id: 'a1', fields: { notes: 'x' } },
      run: () => service.updateLivestock('a1', { notes: 'x' }) },
    { name: 'procesarSalidaGanado', path: 'salida_ganado',
      body: { operation: 'call_sp', fields: { electronic_rfid: '482000000000001' } },
      run: () => service.procesarSalidaGanado('482000000000001') }
  ];

  for (const c of cases) {
    it(`${c.name}: without an active tenant makes no request and throws the createLivestock error`, async () => {
      await expect(c.run()).rejects.toThrow(NO_TENANT);
      http.expectNone(`${base}/${c.path}`);
    });

    it(`${c.name}: with an active tenant sends the same URL and body as before`, async () => {
      tenant = '3';
      const p = c.run();
      const req = http.expectOne(`${base}/${c.path}`);
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual(c.body);
      req.flush({ data: { success: true } });
      await p;
    });
  }

  it.each(['VENDIDO', 'BAJA_MORTANDAD', 'FINALIZADO', 'BAJA_DEPURACION_DATOS', 'MUERTO', ' baja '])(
    'updateLivestock: rejects the status "%s" without a request', async current_status => {
      tenant = '3';
      await expect(service.updateLivestock('a1', { current_status })).rejects.toThrow(FLOW_ONLY_STATUS_MESSAGE);
      http.expectNone(`${base}/cattle_livestock`);
    });
});
