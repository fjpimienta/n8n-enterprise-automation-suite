import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { RoomCardCompactComponent } from './room-card-compact.component';
import { RoomFilterBarComponent } from './room-filter-bar.component';
import { KpiCardComponent } from './kpi-card.component';
import { AgendaPanelComponent } from './agenda-panel.component';
import { NextSidebarComponent } from './next-sidebar.component';
import { BottomNavComponent } from './bottom-nav.component';
import { buildNav } from '../logic/nav';
import { RoomView, toRoomViews } from '../logic/room-view';

function render<T>(type: new () => T, inputs: Record<string, unknown>, providers: unknown[] = []) {
  TestBed.configureTestingModule({ imports: [type], providers: providers as never[] });
  const fixture = TestBed.createComponent(type);
  for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
  fixture.detectChanges();
  return fixture;
}

const room = (o: Record<string, unknown>): RoomView =>
  toRoomViews([{ id: 1, room_number: '101', type: 'DOBLE', status: 'available', cleaning_status: 'clean', hasPendingTicket: false, ...o }])[0];

describe('RoomCardCompactComponent', () => {
  it('shows number, Spanish chip, accessible name and Spanish date line', () => {
    const f = render(RoomCardCompactComponent, { room: room({ status: 'occupied', displayDate: '2026-12-18T00:00:00.000Z', description: '2 camas' }) });
    const el: HTMLElement = f.nativeElement;
    expect(el.querySelector('.h-room__number')?.textContent).toBe('101');
    expect(el.querySelector('.h-chip')?.textContent?.trim()).toBe('Ocupada');
    expect(el.querySelector('.h-room')?.getAttribute('aria-label')).toBe('Habitación 101, Ocupada');
    expect(el.textContent).toContain('Sale 18 dic');
    expect(el.textContent).not.toMatch(/AVAILABLE|OCCUPIED|PAID/);
  });

  it('flags a reported failure without hiding the main status', () => {
    const f = render(RoomCardCompactComponent, { room: room({ hasPendingTicket: true }) });
    expect(f.nativeElement.textContent).toContain('Falla reportada');
    expect(f.nativeElement.textContent).toContain('Disponible');
  });

  it('keeps leading zeros and emits the room id for select and report', () => {
    const f = render(RoomCardCompactComponent, { room: room({ id: 7, room_number: '007' }) });
    const c = f.componentInstance;
    const selected: number[] = []; const reported: number[] = [];
    c.select.subscribe(v => selected.push(v)); c.report.subscribe(v => reported.push(v));
    const el: HTMLElement = f.nativeElement;
    expect(el.querySelector('.h-room__number')?.textContent).toBe('007');
    (el.querySelector('.h-room') as HTMLButtonElement).click();
    (el.querySelector('.h-room__report') as HTMLButtonElement).click();
    expect(selected).toEqual([7]);
    expect(reported).toEqual([7]);
    expect(el.querySelector('.h-room__report')?.getAttribute('aria-label')).toContain('007');
  });

  it('exposes the full chip text as a tooltip so a truncated label stays readable', () => {
    const f = render(RoomCardCompactComponent, { room: room({ hasIncomingToday: true }) });
    const chip = f.nativeElement.querySelector('.h-chip') as HTMLElement;
    expect(chip.textContent?.trim()).toBe('Llegada hoy');
    expect(chip.getAttribute('title')).toBe('Llegada hoy');
  });

  it('shows the guest and the date on one line, and the action button only when one is allowed', () => {
    const f = render(RoomCardCompactComponent, { room: room({ status: 'occupied', isCheckoutDate: true, displayDate: '2026-12-18T00:00:00.000Z' }), guest: 'Ana Pérez', action: 'checkout' });
    const el: HTMLElement = f.nativeElement;
    expect(el.querySelector('.h-room__who')?.textContent).toBe('Ana Pérez · Sale hoy');
    const emitted: unknown[] = [];
    f.componentInstance.act.subscribe(v => emitted.push(v));
    (el.querySelector('.h-room__act') as HTMLButtonElement).click();
    expect(emitted).toEqual([{ roomId: 1, action: 'checkout' }]);
    expect(el.querySelector('.h-room__act')?.getAttribute('aria-label')).toBe('Check-out, habitación 101');
    TestBed.resetTestingModule();
    expect(render(RoomCardCompactComponent, { room: room({}) }).nativeElement.querySelector('.h-room__act')).toBeNull();
  });

  it('hides the report button for rooms already in maintenance', () => {
    const f = render(RoomCardCompactComponent, { room: room({ status: 'maintenance' }) });
    expect(f.nativeElement.querySelector('.h-room__report')).toBeNull();
  });
});

describe('RoomFilterBarComponent', () => {
  it('emits layout and query changes and marks the active layout', () => {
    const f = render(RoomFilterBarComponent, { layout: 'list', query: '' });
    const [grid, list] = Array.from(f.nativeElement.querySelectorAll('.h-seg button')) as HTMLButtonElement[];
    expect(list.getAttribute('aria-pressed')).toBe('true');
    expect(grid.getAttribute('aria-pressed')).toBe('false');
    const seen: string[] = [];
    f.componentInstance.layoutChange.subscribe(v => seen.push(v));
    f.componentInstance.queryChange.subscribe(v => seen.push('q:' + v));
    grid.click();
    const input = f.nativeElement.querySelector('input') as HTMLInputElement;
    input.value = '30'; input.dispatchEvent(new Event('input'));
    expect(seen).toEqual(['grid', 'q:30']);
    expect(f.nativeElement.querySelector('label[for="h-room-search"]')).not.toBeNull();
    expect(f.nativeElement.textContent).not.toContain('Actualizar');
  });
});

describe('KpiCardComponent', () => {
  it('shows unknown as a dash and exposes an accessible name', () => {
    const f = render(KpiCardComponent, { label: 'Llegadas hoy', value: '—', icon: 'login', hint: '' });
    expect(f.nativeElement.querySelector('.h-kpi__value')?.textContent?.trim()).toBe('—');
    expect(f.nativeElement.querySelector('[role=group]')?.getAttribute('aria-label')).toBe('Llegadas hoy: —');
  });
});

describe('KpiCardComponent as a filter', () => {
  it('is a toggle button with aria-pressed that emits on every press', () => {
    const f = render(KpiCardComponent, { label: 'Salen hoy', value: '3', icon: 'logout', hint: 'Por liberar', filterable: true, pressed: true });
    const btn = f.nativeElement.querySelector('button') as HTMLButtonElement;
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    expect(btn.getAttribute('aria-label')).toBe('Salen hoy: 3, Por liberar');
    let presses = 0;
    f.componentInstance.toggle.subscribe(() => presses++);
    btn.click(); btn.click();
    expect(presses).toBe(2);
  });
  it('shows a known zero small and without hint, but keeps the dash for unknown', () => {
    const zero = render(KpiCardComponent, { label: 'Llegan hoy', value: '0', icon: 'login', hint: 'Con reserva', filterable: true });
    expect(zero.nativeElement.querySelector('.h-kpi--zero')).not.toBeNull();
    expect(zero.nativeElement.querySelector('.h-kpi__hint')).toBeNull();
    TestBed.resetTestingModule();
    const unknown = render(KpiCardComponent, { label: 'Llegan hoy', value: '—', icon: 'login', hint: 'Con reserva', filterable: true });
    expect(unknown.nativeElement.querySelector('.h-kpi--zero')).toBeNull();
  });
});

describe('AgendaPanelComponent', () => {
  it('distinguishes unknown from an empty day', () => {
    expect(render(AgendaPanelComponent, { items: null }).nativeElement.textContent).toContain('Sin datos');
    TestBed.resetTestingModule();
    expect(render(AgendaPanelComponent, { items: [] }).nativeElement.textContent).toContain('Nada pendiente por hoy');
  });
  it('lists room number and guest per row and emits the room id', () => {
    const f = render(AgendaPanelComponent, { items: [{ roomId: 7, roomNumber: '107', guest: 'Ana Pérez', kind: 'departure' }, { roomId: 8, roomNumber: '108', guest: '', kind: 'cleaning' }] });
    const rows = Array.from(f.nativeElement.querySelectorAll('.h-agenda__row')) as HTMLButtonElement[];
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('107');
    expect(rows[0].textContent).toContain('Ana Pérez');
    expect(rows[0].getAttribute('aria-label')).toBe('Sale: habitación 107, huésped Ana Pérez');
    expect(rows[1].getAttribute('aria-label')).toBe('Limpiar: habitación 108');
    const picked: number[] = [];
    f.componentInstance.select.subscribe(v => picked.push(v));
    rows[0].click();
    expect(picked).toEqual([7]);
  });
});

describe('AgendaPanelComponent collapsible', () => {
  const items = [{ roomId: 1, roomNumber: '1', guest: 'A', kind: 'departure' as const }, { roomId: 2, roomNumber: '2', guest: 'B', kind: 'departure' as const }, { roomId: 3, roomNumber: '3', guest: '', kind: 'cleaning' as const }];
  it('starts collapsed to a one-line summary and opens on tap', () => {
    const f = render(AgendaPanelComponent, { items, collapsible: true });
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelectorAll('.h-agenda__row').length).toBe(0);
    expect(el.querySelector('.h-agenda__toggle-line')?.textContent?.trim()).toBe('2 salen · 1 por limpiar');
    (el.querySelector('.h-agenda__toggle') as HTMLButtonElement).click();
    f.detectChanges();
    expect(el.querySelectorAll('.h-agenda__row').length).toBe(3);
  });
  it('is unchanged when not collapsible', () => {
    const f = render(AgendaPanelComponent, { items });
    expect(f.nativeElement.querySelector('.h-agenda__toggle')).toBeNull();
    expect(f.nativeElement.querySelectorAll('.h-agenda__row').length).toBe(3);
  });
});
describe('AgendaPanelComponent limit', () => {
  const items = Array.from({ length: 6 }, (_, i) => ({ roomId: i + 1, roomNumber: String(100 + i), guest: '', kind: 'cleaning' as const }));
  it('shows the first rows and expands behind "Ver más"', () => {
    const f = render(AgendaPanelComponent, { items, limit: 4 });
    const el: HTMLElement = f.nativeElement;
    expect(el.querySelectorAll('.h-agenda__row').length).toBe(4);
    const more = el.querySelector('.h-agenda__more') as HTMLButtonElement;
    expect(more.textContent?.trim()).toBe('Ver 2 más');
    more.click(); f.detectChanges();
    expect(el.querySelectorAll('.h-agenda__row').length).toBe(6);
    expect(el.querySelector('.h-agenda__more')?.textContent?.trim()).toBe('Ver menos');
  });
  it('has no toggle when everything fits', () => {
    expect(render(AgendaPanelComponent, { items, limit: 10 }).nativeElement.querySelector('.h-agenda__more')).toBeNull();
  });
});

describe('navigation components', () => {
  it('sidebar renders only the groups it is given, with labelled controls', () => {
    const f = render(NextSidebarComponent, { groups: buildNav(false), dark: false }, [provideRouter([])]);
    const text: string = f.nativeElement.textContent;
    expect(text).toContain('Huéspedes');
    expect(text).not.toContain('Caja y gastos');
    expect(text).toContain('Cerrar sesión');
    expect(f.nativeElement.querySelector('nav')?.getAttribute('aria-label')).toBe('Menú principal');
  });
  it('sidebar folds the ADMIN groups, keeping operation and the current page open and the logout outside the scroll', () => {
    const f = render(NextSidebarComponent, { groups: buildNav(true), url: '/dashboard/personal' }, [provideRouter([])]);
    const el: HTMLElement = f.nativeElement;
    const toggles = () => Array.from(el.querySelectorAll<HTMLButtonElement>('.h-sidebar__group--toggle'));
    const expanded = () => toggles().map(b => b.getAttribute('aria-expanded'));
    expect(expanded()).toEqual(['true', 'true', 'false', 'false']);
    expect(el.querySelector<HTMLElement>('#nav-group-2')?.hidden).toBe(true);
    toggles()[2].click(); f.detectChanges();
    expect(expanded()).toEqual(['true', 'false', 'true', 'false']);
    expect(el.querySelector<HTMLElement>('#nav-group-2')?.hidden).toBe(false);
    f.componentRef.setInput('url', '/dashboard/bitacora'); f.detectChanges();
    expect(expanded()).toEqual(['true', 'false', 'false', 'true']);
    expect(el.querySelector('nav')?.textContent).not.toContain('Cerrar sesión');
    expect(el.querySelector('.h-sidebar__footer')?.textContent).toContain('Cerrar sesión');
  });
  it('sidebar stays fully open for reception', () => {
    const f = render(NextSidebarComponent, { groups: buildNav(false), url: '/dashboard' }, [provideRouter([])]);
    const el: HTMLElement = f.nativeElement;
    expect(el.querySelector('.h-sidebar__group--toggle')).toBeNull();
    expect(el.querySelector('nav [hidden]')).toBeNull();
  });
  it('bottom nav has a labelled "+" for expenses and emits', () => {
    const f = render(BottomNavComponent, {}, [provideRouter([])]);
    let fired = 0; f.componentInstance.expense.subscribe(() => fired++);
    const plus = f.nativeElement.querySelector('.h-bottomnav__plus') as HTMLButtonElement;
    expect(plus.getAttribute('aria-label')).toBe('Registrar gasto');
    plus.click();
    expect(fired).toBe(1);
  });
});

describe('visual polish', () => {
  it('shows a free room next reservation as "18 dic · name", date first, with title and icon but no label text', () => {
    const f = render(RoomCardCompactComponent, { room: room({ status: 'available', displayDate: `${new Date().getFullYear()}-12-18T00:00:00.000Z` }), guest: 'Ana Pérez' });
    const who = f.nativeElement.querySelector('.h-room__who') as HTMLElement;
    expect(who.classList).toContain('h-room__who--upcoming');
    expect(who.querySelector('.h-room__next-date')?.textContent).toBe('18 dic');
    expect(who.querySelector('.h-room__next-guest')?.textContent?.trim()).toBe('· Ana Pérez');
    expect(who.querySelector('app-h-icon')).not.toBeNull();
    expect(who.textContent).not.toContain('Próxima reserva');
    expect(who.getAttribute('title')).toBe('Próxima reserva: 18 dic · Ana Pérez');
    expect(f.nativeElement.querySelector('button')?.getAttribute('aria-label')).toContain('próxima reserva de Ana Pérez, 18 dic');
  });
  it('shows only the date when the next reservation has no name, and nothing without a date', () => {
    const f = render(RoomCardCompactComponent, { room: room({ status: 'available', displayDate: `${new Date().getFullYear()}-12-18` }) });
    expect(f.nativeElement.querySelector('.h-room__next-guest')).toBeNull();
    expect(f.nativeElement.querySelector('.h-room__next-date')?.textContent).toBe('18 dic');
    TestBed.resetTestingModule();
    const none = render(RoomCardCompactComponent, { room: room({ status: 'available' }), guest: 'Ana' });
    expect(none.nativeElement.querySelector('.h-room__who')?.textContent?.trim()).toBe('');
    expect(none.nativeElement.querySelector('.h-room__who')?.getAttribute('title')).toBeNull();
  });
  it('keeps the guest of an occupied room first and not muted', () => {
    const f = render(RoomCardCompactComponent, { room: room({ status: 'occupied', displayDate: '2026-12-18T00:00:00.000Z' }), guest: 'Luis' });
    const who = f.nativeElement.querySelector('.h-room__who') as HTMLElement;
    expect(who.classList).not.toContain('h-room__who--upcoming');
    expect(who.textContent?.trim().startsWith('Luis')).toBe(true);
  });
  it('shows the check-in button always (no hover-only class) and keeps it focusable', () => {
    const checkin = render(RoomCardCompactComponent, { room: room({}), action: 'checkin' });
    const btn = checkin.nativeElement.querySelector('.h-room__act') as HTMLButtonElement;
    expect(btn.textContent?.trim()).toBe('Check-in');
    expect(btn.classList).not.toContain('h-room__act--quiet');
    expect(btn.disabled).toBe(false);
    expect(btn.getAttribute('tabindex')).toBeNull();
  });
  it('shows the check-out time of an occupied room next to "Sale hoy"', () => {
    const f = render(RoomCardCompactComponent, { room: room({ status: 'occupied', isCheckoutDate: true, displayDate: '2026-12-14' }), guest: 'Luis', departureTime: '12:00' });
    expect((f.nativeElement.querySelector('.h-room__who') as HTMLElement).textContent).toContain('Sale hoy 12:00');
  });
  it('highlights cards with items, mutes zeros, and leaves unknown plain', () => {
    const cls = (value: string) => { const f = render(KpiCardComponent, { label: 'X', value, icon: 'login', hint: '', filterable: true }); const c = Array.from((f.nativeElement.querySelector('button') as HTMLElement).classList); TestBed.resetTestingModule(); return c; };
    expect(cls('4')).toContain('h-kpi--active');
    expect(cls('0')).toContain('h-kpi--zero');
    expect(cls('0')).not.toContain('h-kpi--active');
    expect(cls('—')).not.toContain('h-kpi--active');
    expect(cls('—')).not.toContain('h-kpi--zero');
  });
  it('shows the por cobrar total and tomorrow departures when nothing is pending today', () => {
    const f = render(AgendaPanelComponent, { items: [], summary: { receivableTotal: 1200, departuresTomorrow: 3 } });
    const text = f.nativeElement.textContent as string;
    expect(text).toContain('Nada pendiente por hoy');
    expect(text).toContain('Por cobrar');
    expect(text).toContain('1,200');
    expect(text).toContain('Salen mañana');
    expect(text).toContain('3');
    TestBed.resetTestingModule();
    const unknown = render(AgendaPanelComponent, { items: [], summary: { receivableTotal: null, departuresTomorrow: null } });
    expect(unknown.nativeElement.querySelectorAll('dd')[0].textContent).toContain('—');
    TestBed.resetTestingModule();
    const busy = render(AgendaPanelComponent, { items: [{ roomId: 1, roomNumber: '1', guest: '', kind: 'cleaning' }], summary: { receivableTotal: 5, departuresTomorrow: 1 } });
    expect(busy.nativeElement.querySelector('dl')).toBeNull();
  });
});
