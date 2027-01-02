import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { CENSUS_REASON_OPTIONS, CensusReason, HISTORY_REASON_LABELS, LotSummary, Plantation } from '@core/models/agri.model';
import { ExpenseCategory, ExpenseInput, ExpenseUnit } from '@core/models/agri-expense.model';
import { OfflineSessionService } from '@core/services/offline-session.service';
import { ExpenseFormModalComponent } from '@features/agriculture/expenses/expense-form-modal.component';
import { AgriApiService } from '@features/agriculture/services/agri-api.service';
import { todayCdmx, validateCensus } from '@features/agriculture/utils/agri.util';
import { formatMoney, validateExpenseInput } from '@features/agriculture/utils/expense.util';
import { categoryLabel } from '@features/livestock/expenses/livestock-expense.util';
import { CaptureItem, CaptureOutcome, CaptureQuestion, CensusCaptureInput, LivestockCaptureInput } from '../../models/capture.model';
import { OfflineCaptureService } from '../../services/offline-capture.service';
import { livestockDraft, validateLivestockCapture } from '../../utils/livestock-capture.util';
import { LivestockCaptureFormComponent } from '../livestock-capture-form/livestock-capture-form.component';
import { censusDraft, expenseDraft, expenseTitle } from '../../utils/palm-capture.util';

type CensusItem = CaptureItem & { kind: 'PALM_CENSUS' };
type ExpenseItem = CaptureItem & { kind: 'PALM_EXPENSE' };
interface Feedback { ok: boolean; message: string; }

const ACCEPT_LABELS = {
  OLD_DATE: 'La fecha es correcta, enviar', POSSIBLE_DUPLICATE: 'Es otro gasto, enviar', COUNT_CHANGED: 'Registrar mi conteo',
  ANIMAL_LEFT: 'Fue antes de su salida, enviar',
} as const;
const KIND_LABELS = {
  PALM_CENSUS: 'Conteo', PALM_EXPENSE: 'Gasto', LIVESTOCK_WEIGHT: 'Pesaje', LIVESTOCK_HEALTH: 'Sanidad', LIVESTOCK_EXPENSE: 'Gasto', LIVESTOCK_BIRTH: 'Parto',
} as const;
const EVENT_LABELS: Record<string, string> = { VACUNACION: 'Vacunación / Desparasitación', PALPACION: 'Palpación', MONTA: 'Monta / Celo' };

/** Records still on this device: the user reviews, corrects, sends or deletes them. Nothing is sent by itself. */
@Component({
  selector: 'app-capture-pending-page',
  standalone: true,
  imports: [DatePipe, FormsModule, RouterLink, ExpenseFormModalComponent, LivestockCaptureFormComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './capture-pending-page.component.html',
})
export class CapturePendingPageComponent {
  private readonly api = inject(AgriApiService);
  protected readonly captures = inject(OfflineCaptureService);
  protected readonly session = inject(OfflineSessionService);

  readonly reasonOptions = CENSUS_REASON_OPTIONS;
  readonly today = signal(todayCdmx());
  readonly feedback = signal<Feedback | null>(null);
  readonly confirmDiscard = signal<string | null>(null);
  readonly canSend = computed(() => this.session.online() && this.session.state() === 'valid' && !this.captures.busy());
  readonly readyCount = computed(() => this.captures.readyItems().length);

  // Edit: a count or a livestock record inline, a palm expense in the capture form.
  readonly editing = signal<CaptureItem | null>(null);
  readonly editError = signal<string | null>(null);
  readonly census = signal<CensusCaptureInput | null>(null);
  readonly expense = signal<ExpenseInput | null>(null);
  readonly livestock = signal<LivestockCaptureInput | null>(null);
  readonly categories = signal<ExpenseCategory[]>([]);
  readonly units = signal<ExpenseUnit[]>([]);
  readonly plantations = signal<Plantation[]>([]);
  readonly lots = signal<LotSummary[]>([]);
  private lotSeq = 0;

  constructor() {
    void this.captures.refresh();
    // The record being edited is no longer there (another user, company or tab): close the form at once.
    effect(() => {
      const items = this.captures.items();
      untracked(() => {
        const current = this.editing();
        if (current && !items.some(i => i.id === current.id)) this.closeEdit();
      });
    });
  }

  kindLabel(item: CaptureItem): string {
    return KIND_LABELS[item.kind];
  }

  acceptLabel(item: CaptureItem, question: CaptureQuestion): string {
    if (question !== 'POSSIBLE_DUPLICATE' || KIND_LABELS[item.kind] === 'Gasto') return ACCEPT_LABELS[question];
    return item.kind === 'LIVESTOCK_BIRTH' ? 'Es otra cría, enviar' : 'Es otro registro, enviar';
  }

  detail(item: CaptureItem): string {
    switch (item.kind) {
      case 'PALM_CENSUS': return `${item.input.alive} plantas vivas · ${HISTORY_REASON_LABELS[item.input.reason]}`;
      case 'PALM_EXPENSE': return formatMoney(Number(item.payload['amount']));
      case 'LIVESTOCK_WEIGHT': return `${item.payload['weight_kg']} kg`;
      case 'LIVESTOCK_HEALTH': {
        const { eventType, result } = item.input;
        return (EVENT_LABELS[eventType] ?? eventType) + (eventType === 'PALPACION' ? (result === 'PREÑADA' ? ` · Preñada, ${item.payload['dias_gestacion']} días` : ' · Vacía') : '');
      }
      case 'LIVESTOCK_EXPENSE': return `${formatMoney(Number(item.payload['amount']))} · ${categoryLabel(item.input.category)}`;
      case 'LIVESTOCK_BIRTH': return `Cría ${item.input.calfSex === 'MACHO' ? 'macho' : 'hembra'}${item.payload['birth_weight_kg'] ? ` · ${item.payload['birth_weight_kg']} kg` : ''}`;
    }
  }

  note(item: CaptureItem): string {
    switch (item.kind) {
      case 'PALM_CENSUS': return item.input.notes;
      case 'PALM_EXPENSE': return [item.input.supplierName, item.input.description].filter(Boolean).join(' · ');
      default: return item.input.description;
    }
  }

  day(item: CaptureItem): string {
    switch (item.kind) {
      case 'PALM_CENSUS': return item.input.censusDate;
      case 'PALM_EXPENSE': return item.input.expenseDate;
      default: return item.input.eventDate;
    }
  }

  async send(item: CaptureItem, accept = false): Promise<void> {
    this.reset();
    this.report(await this.captures.send(item.id, accept ? item.notice?.question : undefined), item);
  }

  async sendAll(): Promise<void> {
    this.reset();
    const { recorded, stopped } = await this.captures.sendAll();
    const done = recorded === 1 ? '1 registro enviado.' : `${recorded} registros enviados.`;
    const questioned = this.captures.items().some(i => i.notice) ? ' Revisa los que siguen en la lista.' : '';
    this.feedback.set({ ok: !stopped, message: stopped ? `${recorded ? done + ' ' : ''}${stopped}` : done + questioned });
  }

  async discard(item: CaptureItem): Promise<void> {
    this.reset();
    if (!await this.captures.discard(item.id)) this.feedback.set({ ok: false, message: 'No se pudo borrar. Vuelve a abrir la lista.' });
  }

  startEdit(item: CaptureItem): void {
    this.reset();
    this.today.set(todayCdmx());
    this.editing.set(item);
    if (item.kind === 'PALM_CENSUS') {
      this.census.set({ ...item.input });
    } else if (item.kind !== 'PALM_EXPENSE') {
      this.livestock.set({ ...item.input });
    } else {
      this.expense.set({ ...item.input });
      void this.loadCatalogs();
      void this.loadLots(item.input.plantationId);
    }
  }

  closeEdit(): void {
    this.editing.set(null);
    this.census.set(null);
    this.expense.set(null);
    this.livestock.set(null);
    this.editError.set(null);
  }

  setCensus<K extends keyof CensusCaptureInput>(key: K, value: CensusCaptureInput[K]): void {
    this.census.update(c => c && { ...c, [key]: value });
  }

  async saveCensus(): Promise<void> {
    const item = this.editing() as CensusItem | null;
    const input = this.census();
    if (!item || !input) return;
    const error = !input.censusDate ? 'Captura la fecha del conteo.' : validateCensus({
      alive: input.alive, positions: input.positions === null ? '' : String(input.positions), currentPositions: input.basePositions,
      reason: input.reason as CensusReason, censusDate: input.censusDate, today: todayCdmx(), canChangePositions: input.positions !== null,
    });
    if (error) this.editError.set(error);
    else await this.saveDraft(item, censusDraft({ ...input, alive: input.alive.trim() }, item.title));
  }

  async saveExpense(): Promise<void> {
    const item = this.editing() as ExpenseItem | null;
    const input = this.expense();
    if (!item || !input) return;
    const error = validateExpenseInput(input, todayCdmx());
    if (error) {
      this.editError.set(error);
      return;
    }
    // Without the catalogs the names are unknown: the title stays unless the place or category can be read.
    const known = this.categories().length > 0 && this.plantations().length > 0;
    await this.saveDraft(item, expenseDraft(input, known ? expenseTitle(input, this.categories(), this.plantations(), this.lots()) : item.title));
  }

  async saveLivestock(): Promise<void> {
    const item = this.editing();
    const input = this.livestock();
    if (!item || !input || item.kind === 'PALM_CENSUS' || item.kind === 'PALM_EXPENSE') return;
    const error = validateLivestockCapture(item.kind, input, todayCdmx());
    if (error) this.editError.set(error);
    else await this.saveDraft(item, livestockDraft(item.kind, input, item.title));
  }

  async loadLots(plantationId: string): Promise<void> {
    const seq = ++this.lotSeq;
    this.lots.set([]);
    if (!plantationId) return;
    try {
      const { items } = await this.api.getLotSummaries(plantationId);
      if (seq === this.lotSeq) this.lots.set(items.filter(l => l.isActive));
    } catch (error) {
      if (seq === this.lotSeq) this.editError.set((error as Error)?.message || 'No se pudieron cargar los lotes.');
    }
  }

  private async loadCatalogs(): Promise<void> {
    try {
      const [categories, units, plantations] = await Promise.all([
        this.api.getExpenseCategories(), this.api.getExpenseUnits(), this.api.getPlantations(),
      ]);
      this.categories.set(categories.items.filter(c => c.isActive));
      this.units.set(units.items);
      this.plantations.set(plantations.items.filter(p => p.isActive));
    } catch (error) {
      this.editError.set((error as Error)?.message || 'No se pudieron cargar las categorías.');
    }
  }

  private async saveDraft(item: CaptureItem, draft: Parameters<OfflineCaptureService['update']>[1]): Promise<void> {
    if (await this.captures.update(item.id, draft)) this.closeEdit();
    else this.editError.set('No se guardó el cambio. Cierra y vuelve a abrir la lista.');
  }

  private report(outcome: CaptureOutcome, item: CaptureItem): void {
    // A question or a rejection is shown on the record itself.
    if (outcome.kind === 'saved' && (outcome.reason === 'question' || outcome.reason === 'rejected')) return;
    this.feedback.set(outcome.kind === 'recorded'
      ? { ok: true, message: `Registrado: ${item.title}.` } : { ok: false, message: outcome.message });
  }

  private reset(): void {
    this.closeEdit();
    this.feedback.set(null);
    this.confirmDiscard.set(null);
  }
}
