import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { friendlyError } from '@features/finance/logic/gateway-error';
import { formatMoney } from '../../../../next/logic/balance-due';
import { buildRequest, checkCount, cutStamp, differenceKind, differenceOf, MAX_NOTE, OpenShift, ShiftCut } from '../../logic/shift-cut';
import { ShiftCutService } from '../../services/shift-cut.service';

type State = 'loading' | 'ok' | 'no_tenant' | 'unavailable' | 'mixed_companies' | 'error';

/**
 * "Corte de caja": reception types the cash it counted, then sees what the system expected and the difference, and saves.
 * The expected amount is shown only after the count, so the count is not adjusted to it.
 */
@Component({
  selector: 'app-shift-cut',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shift-cut.component.html',
})
export class ShiftCutComponent implements OnInit {
  private service = inject(ShiftCutService);

  readonly state = signal<State>('loading');
  readonly errorMessage = signal('');
  readonly shift = signal<OpenShift | null>(null);
  readonly cuts = signal<ShiftCut[]>([]);
  readonly counted = signal<number | string | null>(null);
  readonly withdrawn = signal<number | string | null>(null);
  readonly note = signal('');
  readonly review = signal<{ counted: number; withdrawn: number } | null>(null);
  readonly formError = signal('');
  readonly notice = signal('');
  readonly busy = signal(false);
  readonly maxNote = MAX_NOTE;
  readonly money = formatMoney;
  readonly stamp = cutStamp;
  readonly kind = differenceKind;

  readonly isFirst = computed(() => this.shift()?.expected === null);
  readonly difference = computed(() => {
    const shift = this.shift(); const review = this.review();
    return shift && review ? differenceOf(shift, review.counted) : 0;
  });

  ngOnInit(): void { void this.reload(); }

  async reload(): Promise<void> {
    this.state.set('loading');
    await this.refresh();
  }

  /** Reads the open shift and the history; true when both are on screen. */
  private async refresh(): Promise<boolean> {
    try {
      const res = await this.service.load();
      if (res.status === 'ok') { this.shift.set(res.shift); this.cuts.set(res.cuts); }
      this.state.set(res.status);
      return res.status === 'ok';
    } catch (error) {
      this.errorMessage.set(friendlyError(error, 'Revisa la conexión e intenta de nuevo.'));
      this.state.set('error');
      return false;
    }
  }

  /** Any change of the amounts takes the user back to the first step. */
  edit(field: 'counted' | 'withdrawn', value: number | string | null): void {
    this[field].set(value);
    this.review.set(null); this.formError.set(''); this.notice.set('');
  }

  /** Reads the amounts again before comparing: a payment may have been recorded while the cash was being counted. */
  async compare(): Promise<void> {
    if (this.busy()) return;
    const check = checkCount(this.counted(), this.withdrawn());
    this.formError.set(check.ok ? '' : check.message);
    this.notice.set('');
    if (!check.ok) return;
    this.busy.set(true);
    if (await this.refresh()) this.review.set({ counted: check.counted, withdrawn: check.withdrawn });
    this.busy.set(false);
  }

  async save(): Promise<void> {
    const shift = this.shift(); const review = this.review();
    if (this.busy() || !shift || !review) return;
    const built = buildRequest(shift, review.counted, review.withdrawn, this.note());
    if (!built.ok) { this.formError.set(built.message); return; }
    this.busy.set(true);
    this.formError.set('');
    const res = await this.service.save(built.request);
    if (res.status === 'done') {
      this.review.set(null); this.counted.set(null); this.withdrawn.set(null); this.note.set('');
      this.notice.set('Corte guardado.');
    } else {
      this.formError.set(res.message);
    }
    if (res.status !== 'refused') await this.refresh();
    this.busy.set(false);
  }

  differenceText(difference: number): string {
    const kind = differenceKind(difference);
    return kind === 'even' ? 'Cuadra' : `${kind === 'short' ? 'Faltan' : 'Sobran'} ${formatMoney(Math.abs(difference))}`;
  }
}
