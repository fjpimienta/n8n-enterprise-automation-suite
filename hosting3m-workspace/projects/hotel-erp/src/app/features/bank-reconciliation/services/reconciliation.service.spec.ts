import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AdminService } from '@features/admin/services/admin.service';
import { GatewayError } from '@features/finance/logic/gateway-error';
import { ReportService } from '@features/finance/services/report.service';
import { TenantService } from 'core-auth';
import { ReconciliationService } from './reconciliation.service';

describe('ReconciliationService', () => {
  let service: ReconciliationService;
  let http: HttpTestingController;
  let company: number | null;
  let source: any;

  beforeEach(() => {
    company = 1;
    source = { bookings: [], expenses: [], capital: [], payments: [{ id: 1, id_company: 1 }], cashMovements: [{ id: 1, id_company: 1 }] };
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(),
        { provide: AdminService, useValue: { getAuthHeaders: () => ({}) } },
        { provide: TenantService, useValue: { activeTenantId: () => company } },
        { provide: ReportService, useValue: { loadLedgerSource: async () => source } }],
    });
    service = TestBed.inject(ReconciliationService);
    http = TestBed.inject(HttpTestingController);
  });
  const model = (m: string) => (r: any) => r.url.endsWith(`/${m}`);
  const tick = () => new Promise(r => setTimeout(r, 0));

  describe('load', () => {
    it('reads tracking, ledger and corrections, never sends a company', async () => {
      const p = service.load();
      await tick();
      const t = http.expectOne(model('hotel_cash_tracking'));
      expect(JSON.stringify(t.request.body)).not.toContain('id_company');
      t.flush({ data: [{ id_company: 1, start_date: '2027-01-01' }] });
      await tick();
      const c = http.expectOne(model('hotel_payment_method_corrections'));
      expect(JSON.stringify(c.request.body)).not.toContain('id_company');
      c.flush({ data: [{}] });
      expect(await p).toMatchObject({ status: 'ok', start: '2027-01-01', corrections: [] });
    });
    it('fails closed without an active company: no request at all', async () => {
      company = null;
      expect(await service.load()).toEqual({ status: 'no_tenant' });
      http.expectNone(() => true);
    });
    it('maps not served, 403, not configured and another company to explicit states', async () => {
      let p = service.load(); await tick();
      http.expectOne(model('hotel_cash_tracking')).flush({ error: true, code: 'MODEL_NOT_ALLOWED' });
      expect(await p).toEqual({ status: 'unavailable' });
      p = service.load(); await tick();
      http.expectOne(model('hotel_cash_tracking')).flush({ error: true, status: 403, message: 'Rol no autorizado' });
      expect(await p).toEqual({ status: 'forbidden' });
      p = service.load(); await tick();
      http.expectOne(model('hotel_cash_tracking')).flush({ data: [{}] });
      expect(await p).toEqual({ status: 'not_configured' });
      p = service.load(); await tick();
      http.expectOne(model('hotel_cash_tracking')).flush({ data: [{ id_company: 2, start_date: '2027-01-01' }] });
      expect(await p).toEqual({ status: 'mixed_companies' });
    });
    it('refuses ledger rows of another company', async () => {
      source.payments = [{ id: 1, id_company: 2 }];
      const p = service.load(); await tick();
      http.expectOne(model('hotel_cash_tracking')).flush({ data: [{ id_company: 1, start_date: '2027-01-01' }] });
      await tick();
      http.expectOne(model('hotel_payment_method_corrections')).flush({ data: [] });
      expect(await p).toEqual({ status: 'mixed_companies' });
    });
    it('is unavailable when the ledger models are not served', async () => {
      source = { ...source, payments: null, cashMovements: null };
      const p = service.load(); await tick();
      http.expectOne(model('hotel_cash_tracking')).flush({ data: [{ id_company: 1, start_date: '2027-01-01' }] });
      expect(await p).toEqual({ status: 'unavailable' });
    });
  });

  describe('writes', () => {
    it('saves one OPENING per missing account dated on the start, without company, actor or id', async () => {
      const p = service.saveOpening({ bank: '1,000.50', cash: '0' }, ['BANK', 'CASH'], '2027-01-01');
      await tick();
      const a = http.expectOne(model('hotel_cash_movements'));
      expect(a.request.body).toEqual({ operation: 'insert', fields: { movement_date: '2027-01-01', type: 'OPENING', account: 'BANK', amount: 1000.5, note: null } });
      a.flush({ data: [{ id: 1 }] });
      await tick();
      const b = http.expectOne(model('hotel_cash_movements'));
      expect(b.request.body.fields).toMatchObject({ account: 'CASH', amount: 0 });
      b.flush({ data: [{ id: 2 }] });
      expect(await p).toEqual(['BANK', 'CASH']);
    });
    it('rejects invalid input before any request', async () => {
      await expect(service.saveOpening({ bank: 'x', cash: '1' }, ['BANK'], '2027-01-01')).rejects.toBeInstanceOf(GatewayError);
      await expect(service.registerTransfer({ type: 'TRANSFER_CASH_TO_BANK', date: '2026-12-31', amount: '5' }, '2027-01-01')).rejects.toBeInstanceOf(GatewayError);
      await expect(service.correctPaymentMethod({ paymentId: 1, newMethod: 'cash', reason: 'abc' }, 'transfer')).rejects.toBeInstanceOf(GatewayError);
      http.expectNone(() => true);
    });
    it('a transfer sends only date, type, amount and note', async () => {
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(new Date());
      const p = service.registerTransfer({ type: 'TRANSFER_BANK_TO_CASH', date: today, amount: '250', note: ' caja chica ' }, '2000-01-01');
      await tick();
      const r = http.expectOne(model('hotel_cash_movements'));
      expect(r.request.body.fields).toEqual({ movement_date: today, type: 'TRANSFER_BANK_TO_CASH', amount: 250, note: 'caja chica' });
      r.flush({ data: [{ id: 3 }] });
      await p;
    });
    it('a correction sends only payment, new method and reason', async () => {
      const p = service.correctPaymentMethod({ paymentId: '12', newMethod: 'cash', reason: ' capturado mal ' }, 'transfer');
      await tick();
      const r = http.expectOne(model('hotel_payment_method_corrections'));
      expect(r.request.body).toEqual({ operation: 'insert', fields: { payment_id: 12, new_method: 'cash', reason: 'capturado mal' } });
      r.flush({ data: [{ id: 1 }] });
      await p;
    });
    it('PERIOD_CLOSED (HTTP 200 + error) is an error in Spanish, never a success', async () => {
      const p = service.correctPaymentMethod({ paymentId: 12, newMethod: 'cash', reason: 'capturado mal' }, 'transfer');
      const caught = p.catch(e => e);
      await tick();
      http.expectOne(model('hotel_payment_method_corrections')).flush({ error: true, code: 'PERIOD_CLOSED', closed_through: '2026-10-31', message: 'x', data: null });
      const e = await caught;
      expect(e).toBeInstanceOf(GatewayError);
      expect(e).toMatchObject({ message: 'El periodo hasta 31/10/2026 está cerrado. Reabre el mes para modificar.', code: 'PERIOD_CLOSED' });
    });
    it('an opening refusal keeps the gateway\'s Spanish message and never leaks SQL', async () => {
      const p = service.saveOpening({ bank: '1', cash: '1' }, ['BANK'], '2027-01-01');
      const caught = p.catch(e => e);
      await tick();
      http.expectOne(model('hotel_cash_movements')).flush({ error: true, code: 'OPENING_EXISTS', message: 'Esa cuenta ya tiene saldo inicial. Corrígelo con un ajuste.', data: null });
      expect(await caught).toMatchObject({ message: 'Esa cuenta ya tiene saldo inicial. Corrígelo con un ajuste.' });
      const p2 = service.saveOpening({ bank: '1', cash: '1' }, ['BANK'], '2027-01-01');
      const c2 = p2.catch(e => e);
      await tick();
      http.expectOne(model('hotel_cash_movements')).flush({ error: true, message: 'Failed query: INSERT INTO hotel_cash_movements (a) VALUES ($1)', data: null });
      expect((await c2).message).toBe('No se pudo guardar el saldo inicial.');
    });
    it('403 and a model that is not served become explicit errors', async () => {
      let c = service.correctPaymentMethod({ paymentId: 1, newMethod: 'cash', reason: 'capturado mal' }, 'transfer').catch(e => e);
      await tick();
      http.expectOne(model('hotel_payment_method_corrections')).flush({ message: 'no' }, { status: 403, statusText: 'Forbidden' });
      expect((await c).message).toBe('Solo el administrador puede hacer esto.');
      c = service.correctPaymentMethod({ paymentId: 1, newMethod: 'cash', reason: 'capturado mal' }, 'transfer').catch(e => e);
      await tick();
      http.expectOne(model('hotel_payment_method_corrections')).flush({ error: true, code: 'MODEL_NOT_ALLOWED' });
      expect((await c).message).toBe('Esta función aún no está habilitada en el servidor.');
    });
    it('without an active company nothing is sent', async () => {
      company = null;
      await expect(service.correctPaymentMethod({ paymentId: 1, newMethod: 'cash', reason: 'capturado mal' }, 'transfer')).rejects.toBeInstanceOf(GatewayError);
      http.expectNone(() => true);
    });
  });
});
