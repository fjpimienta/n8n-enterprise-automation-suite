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
    { label: 'Calendario', route: '/dashboard/calendario', icon: 'calendar', adminOnly: false },
    { label: 'Captura atrasada', route: '/dashboard/captura-atrasada', icon: 'list', adminOnly: true }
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

const TITLES: Record<string, string> = {
  '/dashboard': 'Panel de operación',
  '/dashboard/limpieza': 'Limpieza',
  '/dashboard/mantenimiento': 'Mantenimiento',
  '/dashboard/reservas': 'Reservas',
  '/dashboard/calendario': 'Calendario',
  '/dashboard/captura-atrasada': 'Captura atrasada',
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
  const path = url.split(/[?#]/)[0].replace(/\/+$/, '') || '/dashboard';
  return TITLES[path] ?? BRAND.hotelName;
}
