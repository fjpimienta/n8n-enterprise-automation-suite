import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { OfflineSessionService } from '@core/services/offline-session.service';
import { AgriApiService } from '@features/agriculture/services/agri-api.service';
import { emptyExpenseInput } from '@features/agriculture/utils/expense.util';
import { CaptureItem } from '../../models/capture.model';
import { OfflineCaptureService } from '../../services/offline-capture.service';
import { livestockDraft, livestockInput } from '../../utils/livestock-capture.util';
import { censusDraft, expenseDraft } from '../../utils/palm-capture.util';
import { CapturePendingPageComponent } from './capture-pending-page.component';

const meta = { user: 'ana', id_company: 10, capturedAt: '2026-12-28T15:00:00Z', status: 'pending' as const, sendingAt: null, accepted: [], notice: null, schemaVersion: 1 };
const count = (over: Partial<CaptureItem> = {}) => ({
  ...censusDraft({ rowId: 'r', alive: '18', reason: 'CENSO', censusDate: '2026-12-28', notes: '', baseAlive: 20, basePositions: 20, positions: null }, 'Fila 3 · Lote L1'),
  id: '1', ...meta, ...over,
}) as CaptureItem;
const expense = () => ({ ...expenseDraft({ ...emptyExpenseInput('', '2026-12-28'), categoryId: 'c', amount: '1500.5' }, 'Fertilizante · Gasto general'), id: '2', ...meta }) as CaptureItem;
const weight = (over: Partial<CaptureItem> = {}) => ({
  ...livestockDraft('LIVESTOCK_WEIGHT', livestockInput({ livestockId: 'a', eventDate: '2026-12-28', weightKg: '410' }), 'Arete 123'), id: '3', ...meta, ...over,
}) as CaptureItem;

describe('CapturePendingPageComponent', () => {
  let fixture: ComponentFixture<CapturePendingPageComponent>;
  const items = signal<CaptureItem[]>([]);
  const session = { online: signal(true), state: signal('valid') };
  const captures = {
    items, busy: signal(false), enabled: signal(true), readyItems: () => items().filter(i => !i.notice), refresh: vi.fn(),
    send: vi.fn(), sendAll: vi.fn(), update: vi.fn(), discard: vi.fn(),
  };
  const api = { getExpenseCategories: vi.fn(), getExpenseUnits: vi.fn(), getPlantations: vi.fn(), getLotSummaries: vi.fn() };

  beforeEach(() => {
    vi.resetAllMocks();
    items.set([]); session.online.set(true); session.state.set('valid');
    for (const list of Object.values(api)) list.mockResolvedValue({ items: [] });
    api.getExpenseCategories.mockResolvedValue({ items: [{ id: 'c', name: 'Fertilizante', isActive: true }] });
    TestBed.configureTestingModule({
      imports: [CapturePendingPageComponent],
      providers: [provideRouter([]), { provide: OfflineCaptureService, useValue: captures }, { provide: OfflineSessionService, useValue: session }, { provide: AgriApiService, useValue: api }],
    });
    fixture = TestBed.createComponent(CapturePendingPageComponent);
  });

  const el = () => { fixture.detectChanges(); return fixture.nativeElement as HTMLElement; };
  const button = (text: string) => Array.from(el().querySelectorAll('button')).find(b => b.textContent?.trim() === text)!;
  const settle = async () => { await fixture.whenStable(); return el(); };

  it('shows what each record holds and does not send without a connection or a session', () => {
    items.set([count(), expense()]);
    expect(el().textContent).toContain('Fila 3 · Lote L1');
    expect(el().textContent).toContain('18 plantas vivas');
    expect(el().textContent).toContain('1,500.50');
    expect(button('Enviar 2').disabled).toBe(false);
    session.online.set(false);
    expect(button('Enviar').disabled).toBe(true);
    session.online.set(true); session.state.set('grace');
    expect(button('Enviar').disabled).toBe(true);
    expect(el().querySelector('a[href="/login"]')).not.toBeNull();
  });

  it('accepts exactly the question the server asked', async () => {
    captures.send.mockResolvedValue({ kind: 'recorded', changed: true });
    items.set([count({ notice: { message: 'Ahora tiene 15', question: 'COUNT_CHANGED' } })]);
    expect(el().textContent).toContain('Ahora tiene 15');
    expect(button('Enviar')).toBeUndefined();
    button('Registrar mi conteo').click();
    expect(captures.send).toHaveBeenCalledWith('1', 'COUNT_CHANGED');
    expect((await settle()).textContent).toContain('Registrado: Fila 3');
  });

  it('asks before deleting, and warns when it may have been recorded', () => {
    captures.discard.mockResolvedValue(true);
    items.set([count({ status: 'unconfirmed' })]);
    button('Borrar').click();
    expect(captures.discard).not.toHaveBeenCalled();
    expect(el().textContent).toContain('Pudo haberse registrado');
    button('Sí, borrar').click();
    expect(captures.discard).toHaveBeenCalledWith('1');
  });

  it('edits a count with the same rules as the capture', async () => {
    captures.update.mockResolvedValue(true);
    items.set([count()]);
    button('Editar').click();
    el();
    fixture.componentInstance.setCensus('alive', '21');
    await fixture.componentInstance.saveCensus();
    expect(el().textContent).toContain('no pueden superar');
    fixture.componentInstance.setCensus('alive', '17');
    await fixture.componentInstance.saveCensus();
    expect(captures.update).toHaveBeenCalledWith('1', expect.objectContaining({ kind: 'PALM_CENSUS', payload: expect.objectContaining({ alive_plants: 17, base_alive: 20 }) }));
  });

  it('shows, questions and edits a livestock record', async () => {
    captures.update.mockResolvedValue(true);
    items.set([weight({ notice: { message: 'Ya salió', question: 'ANIMAL_LEFT' } })]);
    expect(el().textContent).toContain('Pesaje del 28/12/2026');
    expect(el().textContent).toContain('410 kg');
    expect(button('Fue antes de su salida, enviar')).toBeDefined();
    items.set([weight({ notice: { message: 'm', question: 'POSSIBLE_DUPLICATE' } })]);
    expect(button('Es otro registro, enviar')).toBeDefined();
    button('Editar').click();
    await settle();
    const field = el().querySelector<HTMLInputElement>('#lsc-weight')!;
    const type = (value: string) => { field.value = value; field.dispatchEvent(new Event('input')); };
    type('0');
    await fixture.componentInstance.saveLivestock();
    expect(el().textContent).toContain('1 kg o más');
    type('405');
    button('Guardar').click();
    await settle();
    expect(captures.update).toHaveBeenCalledWith('3', expect.objectContaining({ kind: 'LIVESTOCK_WEIGHT', payload: { livestock_id: 'a', event_date: '2026-12-28', weight_kg: 405 } }));
  });

  it('edits an expense in the capture form, and closes it when the record is gone', async () => {
    captures.update.mockResolvedValue(true);
    items.set([expense()]);
    button('Editar').click();
    await settle();
    expect(el().querySelector('app-expense-form-modal [role="dialog"]')).not.toBeNull();
    fixture.componentInstance.expense.update(e => e && { ...e, amount: '20' });
    await fixture.componentInstance.saveExpense();
    expect(captures.update).toHaveBeenCalledWith('2', expect.objectContaining({ payload: expect.objectContaining({ amount: '20.00' }) }));
    button('Editar').click();
    el();
    items.set([]);
    expect(el().querySelector('[role="dialog"]')).toBeNull();
  });
});
