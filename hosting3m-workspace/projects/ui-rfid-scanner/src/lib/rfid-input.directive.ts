import { DestroyRef, Directive, ElementRef, inject, input, output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { isValidIso15 } from './rfid-frame';
import { RfidScannerService } from './rfid-scanner.service';

export type RfidInputMode = 'replace' | 'insert';

/**
 * Applies a scanned number to the current text of an input.
 *  - `replace`: the field becomes the scanned number (identifier fields).
 *  - `insert`: the number goes at the cursor (or over the selection), padded with spaces so it
 *    never glues to neighbouring words (free-text fields).
 */
export function applyScan(
  current: string,
  selectionStart: number | null,
  selectionEnd: number | null,
  iso: string,
  mode: RfidInputMode,
): { value: string; caret: number } {
  if (mode === 'replace') {
    return { value: iso, caret: iso.length };
  }
  const start = selectionStart ?? current.length;
  const end = selectionEnd ?? start;
  const before = current.slice(0, start);
  const after = current.slice(end);
  const lead = before !== '' && !/\s$/.test(before) ? ' ' : '';
  const trail = after !== '' && !/^\s/.test(after) ? ' ' : '';
  const value = before + lead + iso + trail + after;
  return { value, caret: (before + lead + iso).length };
}

/**
 * Fills a text input with the 15-digit ISO number read by the reader.
 *
 * Usage:
 *   <input libRfidInput formControlName="electronic_rfid" />
 *   <input libRfidInput libRfidInputMode="insert" [(ngModel)]="draft" />
 *
 * It only reacts while the input has focus (so a scan never writes into a hidden field) and never
 * touches a disabled or read-only input. It dispatches a native `input` event so Angular forms
 * (ngModel / reactive) pick up the value. It never sends or submits anything.
 */
@Directive({
  selector: 'input[libRfidInput], textarea[libRfidInput]',
  standalone: true,
})
export class RfidInputDirective {
  private readonly element =
    inject<ElementRef<HTMLInputElement | HTMLTextAreaElement>>(ElementRef);
  private readonly scanner = inject(RfidScannerService);

  /** Set to false to accept scans even when the input is not focused. */
  readonly requireFocus = input(true, { alias: 'libRfidInputRequireFocus' });
  readonly mode = input<RfidInputMode>('replace', { alias: 'libRfidInputMode' });
  /** Emits the validated ISO number after it was written into the input. */
  readonly rfidScanned = output<string>();

  constructor() {
    this.scanner.scan$.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe((iso) => {
      const el = this.element.nativeElement;
      if (!isValidIso15(iso) || el.disabled || el.readOnly) return;
      if (this.requireFocus() && el.ownerDocument.activeElement !== el) return;
      const { value, caret } = applyScan(
        el.value,
        el.selectionStart,
        el.selectionEnd,
        iso,
        this.mode(),
      );
      el.value = value;
      try {
        el.setSelectionRange(caret, caret);
      } catch {
        // Some input types do not support selection.
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
      this.rfidScanned.emit(iso);
    });
  }
}
