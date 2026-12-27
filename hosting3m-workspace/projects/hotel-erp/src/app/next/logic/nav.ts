import type { HIconName } from '../../shared/ui/h-icon/h-icon.component';
import { BRAND } from '../../brand/brand';

export interface NavLink { label: string; route: string; icon: HIconName; adminOnly: boolean }
export interface NavGroup { title: string; links: NavLink[] }

const NAV: NavGroup[] = [
  { title: 'Operaciones', links: [
    { label: 'Panel', route: '/dashboard', icon: 'grid', adminOnly: false },
    { label: 'Limpieza', route: '/dashboard/limpieza', icon: 'brush', adminOnly: false },
    { label: 'Mantenimiento', route: '/dashboard/mantenimiento', icon: 'tool', adminOnly: false },
    { label: 'Reservas', route: '/dashboard/reservas', icon: 'calendar', adminOnly: false },
    { label: 'Disponibilidad', route: '/dashboard/disponibilidad', icon: 'bed', adminOnly: false },
    { label: 'Calendario', route: '/dashboard/calendario', icon: 'calendar', adminOnly: false },
    { label: 'Corte de caja', route: '/dashboard/corte', icon: 'wallet', adminOnly: false },
    { label: 'Captura atrasada', route: '/dashboard/captura-atrasada', icon: 'list', adminOnly: true },
    { label: 'Resumen del día', route: '/dashboard/resumen', icon: 'chart-bar', adminOnly: true }
  ] },
  { title: 'Administración', links: [
    { label: 'Huéspedes', route: '/dashboard/huespedes', icon: 'users', adminOnly: false },
    { label: 'Personal', route: '/dashboard/personal', icon: 'user-check', adminOnly: true },
    { label: 'Inventario', route: '/dashboard/inventario', icon: 'box', adminOnly: true }
  ] },
  { title: 'Finanzas', links: [
    { label: 'Caja y gastos', route: '/dashboard/finanzas', icon: 'wallet', adminOnly: true },
    { label: 'Indicadores', route: '/dashboard/indicadores', icon: 'chart-bar', adminOnly: true },
    { label: 'Conciliación', route: '/dashboard/conciliacion', icon: 'wallet', adminOnly: true }
  ] },
  { title: 'Control', links: [
    { label: 'Cierre de periodos', route: '/dashboard/cierres', icon: 'lock', adminOnly: true },
    { label: 'Bitácora', route: '/dashboard/bitacora', icon: 'list', adminOnly: true }
  ] }
];

/** Menu for the `next` shell. Mirrors the ADMIN-only route guards: those entries are hidden for everyone else. */
export function buildNav(isAdmin: boolean): NavGroup[] {
  return NAV
    .map(g => ({ title: g.title, links: g.links.filter(l => !l.adminOnly || isAdmin) }))
    .filter(g => g.links.length > 0);
}

/** Path without query, fragment or trailing slash. */
function toPath(url: string): string {
  return url.split(/[?#]/)[0].replace(/\/+$/, '') || '/dashboard';
}

/** Long menus (ADMIN) fold their groups so they fit a phone; short ones (reception) stay fully open. */
export function isCollapsible(groups: NavGroup[]): boolean {
  return groups.length > 2;
}

/** Groups open on arrival: the first one (daily operation) and the one holding the current page. */
export function defaultOpenGroups(groups: NavGroup[], url: string): string[] {
  const path = toPath(url);
  return groups.filter((g, i) => i === 0 || g.links.some(l => l.route === path)).map(g => g.title);
}

/** Toggles a group. Opening one closes the others except the first, so the menu keeps a phone-friendly height. */
export function toggleGroup(groups: NavGroup[], open: string[], title: string): string[] {
  if (open.includes(title)) return open.filter(t => t !== title);
  const first = groups[0]?.title;
  return title === first ? [...open, title] : [...open.filter(t => t === first), title];
}

const TITLES: Record<string, string> = {
  '/dashboard': 'Panel de operación',
  '/dashboard/limpieza': 'Limpieza',
  '/dashboard/mantenimiento': 'Mantenimiento',
  '/dashboard/reservas': 'Reservas',
  '/dashboard/disponibilidad': 'Disponibilidad',
  '/dashboard/calendario': 'Calendario',
  '/dashboard/corte': 'Corte de caja',
  '/dashboard/captura-atrasada': 'Captura atrasada',
  '/dashboard/resumen': 'Resumen del día',
  '/dashboard/huespedes': 'Huéspedes',
  '/dashboard/personal': 'Personal',
  '/dashboard/inventario': 'Inventario',
  '/dashboard/finanzas': 'Caja y gastos',
  '/dashboard/indicadores': 'Indicadores hoteleros',
  '/dashboard/conciliacion': 'Conciliación banco y efectivo',
  '/dashboard/cierres': 'Cierre de periodos',
  '/dashboard/bitacora': 'Bitácora de auditoría'
};

export function pageTitle(url: string): string {
  return TITLES[toPath(url)] ?? BRAND.hotelName;
}
