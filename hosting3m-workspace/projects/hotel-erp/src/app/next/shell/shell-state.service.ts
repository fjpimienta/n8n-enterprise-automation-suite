import { Injectable, Signal, signal } from '@angular/core';

/** Reload offered by the page on screen; the top bar shows it next to the theme button. */
export interface PageRefresh { run: () => void; busy: Signal<boolean> }

/** UI-only state shared between the `next` shell and the home page. Holds no business data. */
@Injectable({ providedIn: 'root' })
export class ShellStateService {
  /** Set by the shell's expense buttons; the home page opens its expense modal and clears it. */
  readonly expensePending = signal(false);
  requestExpense(): void { this.expensePending.set(true); }

  /** `null` when the page on screen offers no reload: the top bar then hides the button. */
  readonly pageRefresh = signal<PageRefresh | null>(null);
}
