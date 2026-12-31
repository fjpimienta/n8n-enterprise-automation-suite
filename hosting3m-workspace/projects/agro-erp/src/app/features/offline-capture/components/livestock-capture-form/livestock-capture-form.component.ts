import { ChangeDetectionStrategy, Component, input, model, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { EXPENSE_CATEGORY_LABELS } from '@features/livestock/expenses/livestock-expense.util';
import { LivestockCaptureInput, LivestockCaptureKind } from '../../models/capture.model';

/** Corrects a livestock record that is still on the device. The animal does not change: a wrong one is deleted and captured again. */
@Component({
  selector: 'app-livestock-capture-form',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let v = value();
    <form class="mt-3" (ngSubmit)="save.emit()">
      @if (error(); as message) { <div class="alert alert-danger py-2" role="alert">{{ message }}</div> }
      <div class="row g-2">
        <div class="col-6 col-md-3">
          <label class="form-label" for="lsc-date">Fecha</label>
          <input id="lsc-date" name="date" type="date" class="form-control" [max]="today()" [ngModel]="v.eventDate" (ngModelChange)="set('eventDate', $event)">
        </div>
        @if (kind() === 'LIVESTOCK_WEIGHT' || kind() === 'LIVESTOCK_BIRTH') {
        <div class="col-6 col-md-3">
          <label class="form-label" for="lsc-weight">{{ kind() === 'LIVESTOCK_BIRTH' ? 'Peso al nacer (kg)' : 'Peso (kg)' }}</label>
          <input id="lsc-weight" name="weight" type="text" inputmode="decimal" class="form-control" [ngModel]="v.weightKg" (ngModelChange)="set('weightKg', $event)">
        </div>
        }
        @if (kind() === 'LIVESTOCK_BIRTH') {
        <div class="col-6 col-md-3">
          <label class="form-label" for="lsc-sex">Sexo de la cría</label>
          <select id="lsc-sex" name="sex" class="form-select" [ngModel]="v.calfSex" (ngModelChange)="set('calfSex', $event)">
            <option value="HEMBRA">Hembra</option><option value="MACHO">Macho</option>
          </select>
        </div>
        }
        @if (kind() === 'LIVESTOCK_HEALTH' && v.eventType === 'PALPACION') {
        <div class="col-6 col-md-3">
          <label class="form-label" for="lsc-result">Diagnóstico</label>
          <select id="lsc-result" name="result" class="form-select" [ngModel]="v.result" (ngModelChange)="set('result', $event)">
            <option value="VACIA">Vacía</option><option value="PREÑADA">Preñada</option>
          </select>
        </div>
        @if (v.result === 'PREÑADA') {
        <div class="col-6 col-md-3">
          <label class="form-label" for="lsc-days">Días de gestación</label>
          <input id="lsc-days" name="days" type="text" inputmode="numeric" class="form-control" [ngModel]="v.gestationDays" (ngModelChange)="set('gestationDays', $event)">
        </div>
        }
        }
        @if (kind() === 'LIVESTOCK_EXPENSE') {
        <div class="col-6 col-md-3">
          <label class="form-label" for="lsc-amount">Costo total (MXN)</label>
          <input id="lsc-amount" name="amount" type="text" inputmode="decimal" class="form-control" [ngModel]="v.amount" (ngModelChange)="set('amount', $event)">
        </div>
        <div class="col-6 col-md-3">
          <label class="form-label" for="lsc-category">Categoría</label>
          <select id="lsc-category" name="category" class="form-select" [ngModel]="v.category" (ngModelChange)="set('category', $event)">
            @for (o of categories; track o[0]) { <option [value]="o[0]">{{ o[1] }}</option> }
          </select>
        </div>
        }
        @if (kind() !== 'LIVESTOCK_WEIGHT') {
        <div class="col-12">
          <label class="form-label" for="lsc-notes">{{ kind() === 'LIVESTOCK_EXPENSE' ? 'Descripción' : 'Notas' }}</label>
          <textarea id="lsc-notes" name="notes" class="form-control" rows="2" [ngModel]="v.description" (ngModelChange)="set('description', $event)"></textarea>
        </div>
        }
      </div>
      <div class="btn-list mt-2">
        <button type="submit" class="btn btn-primary">Guardar</button>
        <button type="button" class="btn" (click)="cancelled.emit()">Cancelar</button>
      </div>
    </form>
  `,
})
export class LivestockCaptureFormComponent {
  readonly kind = input.required<LivestockCaptureKind>();
  readonly value = model.required<LivestockCaptureInput>();
  readonly today = input.required<string>();
  readonly error = input<string | null>(null);
  readonly save = output<void>();
  readonly cancelled = output<void>();
  readonly categories = Object.entries(EXPENSE_CATEGORY_LABELS);

  set(key: keyof LivestockCaptureInput, value: string): void {
    this.value.update(v => ({ ...v, [key]: value }));
  }
}
