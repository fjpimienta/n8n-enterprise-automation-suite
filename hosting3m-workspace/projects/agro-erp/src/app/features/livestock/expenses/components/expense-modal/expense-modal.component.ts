import { Component, inject, signal, computed, output, Input, OnChanges, SimpleChanges, ChangeDetectionStrategy } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { CattleApiService, UNCONFIRMED_EXPENSE_MESSAGE } from '@core/services/cattle-api.service';
import { CattleDataService } from '@core/services/cattle-data.service';
import { OfflineSessionService } from '@core/services/offline-session.service';
import { OfflineCaptureService } from '@features/offline-capture/services/offline-capture.service';
import { animalTitle, livestockDraft, livestockInput, validateLivestockCapture } from '@features/offline-capture/utils/livestock-capture.util';
import { ToastService } from '@shared/services/toast.service';
import { CategoryChipsComponent } from '@shared/expenses-ui/category-chips.component';
import { formatMoney } from '@shared/expenses-ui/expenses-ui.util';
import { EXPENSE_CATEGORY_LABELS } from '../../livestock-expense.util';
import { healthEventDay, todayInMexicoCity } from '../../../panel-livestock.util';

@Component({
  selector: 'app-expense-modal',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, FormsModule, CategoryChipsComponent],
  templateUrl: './expense-modal.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ExpenseModalComponent implements OnChanges {
  private fb = inject(FormBuilder);
  private cattleApi = inject(CattleApiService);
  private cattleData = inject(CattleDataService);
  private captures = inject(OfflineCaptureService);
  private toast = inject(ToastService);
  protected readonly online = inject(OfflineSessionService).online;

  /** Animal pre-seleccionado desde contexto externo (ej. modal de COSTOS) */
  @Input() preSelectedAnimal: any = null;

  public onClose = output<void>();
  public onSaveSuccess = output<void>();

  protected readonly eventDay = healthEventDay;

  public isSubmitting = signal(false);
  /** Why the last attempt failed; stays visible (with the captured data) until the next attempt. */
  public saveError = signal<string | null>(null);
  public loadingHealthLogs = signal(false);

  // Estado del buscador de animal
  public searchQuery = signal('');
  public selectedAnimal = signal<any>(null);
  public showDropdown = signal(false);
  public healthLogs = signal<any[]>([]);
  public selectedHealthEventId = signal<string | null>(null);

  // Animales filtrados por lo que escribe el usuario
  public filteredAnimals = computed(() => {
    const query = this.searchQuery().toLowerCase().trim();
    if (!query || query.length < 2) return [];
    return this.cattleData.cattleList()
      .filter(a =>
        a.rfid_siniiga?.toLowerCase().includes(query) ||
        a.numero_fuego?.toLowerCase().includes(query)
      )
      .slice(0, 8);
  });

  public expenseForm = this.fb.group({
    expense_date: [todayInMexicoCity(), Validators.required],
    category:     ['', Validators.required],
    amount:       [null as number | null, [Validators.required, Validators.min(0.01)]],
    quantity:     [null as number | null],
    unit_measure: ['KG'],
    description:  ['']
  });

  // Layout-only helpers (the form, its validators, defaults and payload are unchanged).
  public readonly categoryOptions = Object.entries(EXPENSE_CATEGORY_LABELS).map(([value, label]) => ({ value, label }));
  private formValue = toSignal(this.expenseForm.valueChanges, { initialValue: this.expenseForm.value });
  public category = computed(() => this.formValue().category ?? '');
  public saveLabel = computed(() => {
    const amount = Number(this.formValue().amount);
    return this.expenseForm.valid && Number.isFinite(amount) && amount > 0 ? `Guardar gasto · ${formatMoney(amount)}` : 'Guardar gasto';
  });

  public pickCategory(value: string) {
    this.expenseForm.controls.category.setValue(value);
    this.expenseForm.controls.category.markAsTouched();
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['preSelectedAnimal'] && this.preSelectedAnimal) {
      this.selectedAnimal.set(this.preSelectedAnimal);
      this.loadHealthLogs(this.preSelectedAnimal.id);
    }
  }

  get isAnimalLocked(): boolean {
    return this.preSelectedAnimal !== null;
  }

  onSearchInput(value: string) {
    this.searchQuery.set(value);
    this.showDropdown.set(value.length >= 2);
    if (!value) this.clearAnimal();
  }

  selectAnimal(animal: any) {
    this.selectedAnimal.set(animal);
    this.searchQuery.set(animal.rfid_siniiga);
    this.showDropdown.set(false);
    this.selectedHealthEventId.set(null);
    this.healthLogs.set([]);
    this.loadHealthLogs(animal.id);
  }

  clearAnimal() {
    this.selectedAnimal.set(null);
    this.searchQuery.set('');
    this.healthLogs.set([]);
    this.selectedHealthEventId.set(null);
    this.showDropdown.set(false);
  }

  private async loadHealthLogs(livestockId: string) {
    this.loadingHealthLogs.set(true);
    try {
      const logs = await this.cattleApi.getHealthLogsByAnimal(livestockId);
      this.healthLogs.set(logs);
    } finally {
      this.loadingHealthLogs.set(false);
    }
  }

  async submit() {
    if (this.expenseForm.invalid) {
      this.expenseForm.markAllAsTouched();
      return;
    }
    if (this.isSubmitting()) return;

    this.saveError.set(null);
    this.isSubmitting.set(true);
    try {
      if (this.captures.livestockEnabled()) {
        await this.submitCapture();
        return;
      }
      const animal = this.selectedAnimal();
      await this.cattleApi.createExpense({
        ...this.expenseForm.value,
        livestock_id:    animal ? animal.id : null,
        health_event_id: this.selectedHealthEventId() || null
      });

      this.onSaveSuccess.emit();
      this.resetForm();
    } catch (error) {
      console.error('Error en el pipeline de guardado:', error);
      this.saveError.set(expenseErrorMessage(error));
    } finally {
      this.isSubmitting.set(false);
    }
  }

  /** Recorded now, or kept in «Pendientes» without a connection or when the server asks something. */
  private async submitCapture(): Promise<void> {
    const animal = this.selectedAnimal();
    const form = this.expenseForm.getRawValue();
    const input = livestockInput({
      livestockId: animal?.id ?? '', healthEventId: animal ? this.selectedHealthEventId() ?? '' : '', eventDate: form.expense_date ?? '', category: form.category ?? '',
      amount: String(form.amount ?? ''), quantity: String(form.quantity ?? ''), unitMeasure: form.unit_measure ?? '', description: form.description ?? '',
    });
    const invalid = validateLivestockCapture('LIVESTOCK_EXPENSE', input, todayInMexicoCity());
    if (invalid) {
      this.saveError.set(invalid);
      return;
    }
    const outcome = await this.captures.submit(
      livestockDraft('LIVESTOCK_EXPENSE', input, animal ? animalTitle(animal.rfid_siniiga, animal.numero_fuego) : 'Gasto general'));
    if (outcome.kind === 'refused') {
      this.saveError.set(outcome.message);
      return;
    }
    if (outcome.kind === 'saved') this.toast.info(outcome.reason === 'question' ? `${outcome.message} Quedó en «Pendientes».` : outcome.message);
    this.onSaveSuccess.emit();
    this.resetForm();
  }

  private resetForm() {
    this.expenseForm.reset({
      expense_date: todayInMexicoCity(),
      unit_measure: 'KG'
    });
    if (!this.isAnimalLocked) this.clearAnimal();
    this.selectedHealthEventId.set(null);
    this.healthLogs.set([]);
  }
}

/**
 * User text of a failed save. Only an explicit answer of the gateway means "not saved"; a dropped connection or a
 * server failure leaves it unknown, so the user is told to check before repeating. Never shows the HTTP URL.
 */
function expenseErrorMessage(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status < 400 || error.status >= 500) return UNCONFIRMED_EXPENSE_MESSAGE;
    // The gateway's 401 answers with `mensaje`; its other rejections use `message`.
    return notSavedMessage(error.error?.message ?? error.error?.mensaje);
  }
  const message = error instanceof Error ? error.message : '';
  return message === UNCONFIRMED_EXPENSE_MESSAGE ? message : notSavedMessage(message);
}

function notSavedMessage(reason: unknown): string {
  const message = typeof reason === 'string' ? reason.trim() : '';
  return message ? `El gasto no se guardó: ${message}` : 'El gasto no se guardó. Intenta de nuevo.';
}
