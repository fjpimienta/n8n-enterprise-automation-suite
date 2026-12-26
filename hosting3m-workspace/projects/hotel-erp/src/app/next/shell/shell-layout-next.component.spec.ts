import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from 'core-auth';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeService } from '@core/services/theme.service';
import { ShellLayoutNextComponent } from './shell-layout-next.component';
import { ShellStateService } from './shell-state.service';

function setup() {
  // jsdom has no matchMedia; the layout reads it for the iOS install prompt.
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  TestBed.configureTestingModule({
    imports: [ShellLayoutNextComponent],
    providers: [
      provideRouter([]),
      { provide: AuthService, useValue: { hasRole: () => true, currentUser: () => null, logout: vi.fn() } },
      { provide: ThemeService, useValue: { currentTheme: signal('dark'), toggleTheme: vi.fn() } }
    ]
  });
  const fixture = TestBed.createComponent(ShellLayoutNextComponent);
  fixture.detectChanges();
  const bar = (fixture.nativeElement as HTMLElement).querySelector('.h-topbar')!;
  return { fixture, bar, shell: TestBed.inject(ShellStateService), button: () => bar.querySelector<HTMLButtonElement>('[aria-label="Actualizar"]') };
}

describe('ShellLayoutNextComponent: reload button in the top bar', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is hidden when the page offers no reload', () => {
    expect(setup().button()).toBeNull();
  });

  it('sits right before the theme button, runs the reload of the page and shows when it is loading', () => {
    const t = setup();
    const run = vi.fn();
    const busy = signal(false);
    const refresh = { run, busy, updatedAt: signal(new Date()) };
    t.shell.offerRefresh(refresh);
    t.fixture.detectChanges();
    const button = t.button()!;
    expect(button.nextElementSibling?.getAttribute('aria-label')).toBe('Cambiar a modo claro');
    expect(t.bar.querySelector('.h-topbar__updated')?.textContent).toMatch(/^Actualizado \d/);
    button.click();
    expect(run).toHaveBeenCalledTimes(1);
    busy.set(true);
    t.fixture.detectChanges();
    expect(button.getAttribute('aria-busy')).toBe('true');
    t.shell.withdrawRefresh(refresh);
    t.fixture.detectChanges();
    expect(t.button()).toBeNull();
  });

  it('a page that leaves does not remove the reload of the page that replaced it', () => {
    const t = setup();
    const offer = () => ({ run: vi.fn(), busy: signal(false), updatedAt: signal<Date | null>(null) });
    const [old, next] = [offer(), offer()];
    t.shell.offerRefresh(old);
    t.shell.offerRefresh(next);
    t.shell.withdrawRefresh(old);
    t.fixture.detectChanges();
    expect(t.button()).not.toBeNull();
    expect(t.bar.querySelector('.h-topbar__updated')).toBeNull(); // unknown time: nothing is claimed
  });
});
