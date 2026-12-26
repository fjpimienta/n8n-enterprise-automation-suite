/**
 * UI variant seam (`next` UI, real backend). Replaces `ui-variant.ts` only in the `production-next` configuration.
 * It carries the `next` screens, routes and theme scope and registers NO HTTP interceptor: every request goes through
 * the same chain as the classic UI. The `demo` configuration builds on this file (see `ui-variant.next.demo.ts`).
 */
import type { HttpInterceptorFn } from '@angular/common/http';
import { provideAppInitializer, type EnvironmentProviders, type Provider } from '@angular/core';
import type { Routes } from '@angular/router';
import { roleGuard } from 'core-auth';
import { AvailabilityNextComponent } from '../next/availability/availability-next.component';
import { DailySummaryNextComponent } from '../next/daily-summary/daily-summary-next.component';
import { HousekeepingNextComponent } from '../next/housekeeping/housekeeping-next.component';
import { MaintenanceNextComponent } from '../next/maintenance/maintenance-next.component';

export { LoginNextComponent as LoginPageComponent } from '../next/login/login-next.component';
export { HomeNextComponent as HomePageComponent } from '../next/home/home-next.component';
export { ShellLayoutNextComponent as ShellLayoutComponent } from '../next/shell/shell-layout-next.component';

export const UI_MODE: 'classic' | 'next' = 'next';

/** Extra HTTP interceptors (none: the `next` UI talks to the real gateway through the shared chain). */
export const uiHttpInterceptors: HttpInterceptorFn[] = [];

/**
 * Child routes that exist only in the `next` UI. They are listed BEFORE the classic children in `app.routes.ts`, so
 * `mantenimiento` here replaces the classic monitor page in `next` (in classic this list is empty).
 */
export const uiChildRoutes: Routes = [
  { path: 'limpieza', component: HousekeepingNextComponent },
  { path: 'mantenimiento', component: MaintenanceNextComponent },
  { path: 'disponibilidad', component: AvailabilityNextComponent },
  { path: 'resumen', component: DailySummaryNextComponent, canActivate: [roleGuard(['ADMIN'])] }
];

/** Activates the `theme-hotel` scope; every `next` style is gated on this class. */
export const uiProviders: (Provider | EnvironmentProviders)[] = [
  provideAppInitializer(() => { document.body.classList.add('theme-hotel'); })
];
