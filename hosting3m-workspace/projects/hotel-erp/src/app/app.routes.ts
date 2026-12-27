import { Routes } from '@angular/router';
import { UnauthorizedComponent } from './shared/ui/unauthorized/unauthorized.component';
import { LoginPageComponent, HomePageComponent, ShellLayoutComponent, uiChildRoutes } from './ui-variant/ui-variant';
import { ReservationManagerComponent } from '@features/booking/components/reservation-manager/reservation-manager.component';
import { MaintenanceMonitorModalComponent } from '@features/dashboard/components/maintenance-monitor-modal/maintenance-monitor-modal.component';
import { GuestListComponent } from '@features/admin/components/guest-list/guest-list.component';
import { UserListComponent } from '@features/admin/components/user-list/user-list.component';
import { DailyReportModalComponent } from '@features/finance/components/daily-report-modal/daily-report-modal.component';
import { HotelKpisComponent } from '@features/finance/components/hotel-kpis/hotel-kpis.component';
import { AuditLogComponent } from '@features/audit/components/audit-log/audit-log.component';
import { BankReconciliationComponent } from '@features/bank-reconciliation/components/bank-reconciliation/bank-reconciliation.component';
import { PeriodCloseComponent } from '@features/period-close/components/period-close/period-close.component';
import { ShiftCutComponent } from '@features/shift-cut/components/shift-cut/shift-cut.component';
import { CalendarComponent } from '@features/calendar/components/calendar/calendar.component';
import { BackfillCaptureComponent } from '@features/booking/components/backfill-capture/backfill-capture.component';
import { InventoryManagerComponent } from '@features/admin/components/inventory-manager/inventory-manager.component';

// 🚀 IMPORTAMOS LOS GUARDS DESDE LA LIBRERÍA
import { authGuard, roleGuard } from 'core-auth';

export const routes: Routes = [
  { path: 'login', component: LoginPageComponent },
  {
    path: 'dashboard',
    component: ShellLayoutComponent,
    canActivate: [authGuard], // <-- Ahora usa el Guard blindado
    children: [
      ...uiChildRoutes,
      { path: '', component: HomePageComponent },
      { path: 'mantenimiento', component: MaintenanceMonitorModalComponent },
      { path: 'reservas', component: ReservationManagerComponent },
      { path: 'calendario', component: CalendarComponent },
      { path: 'corte', component: ShiftCutComponent },
      { path: 'captura-atrasada', component: BackfillCaptureComponent, canActivate: [roleGuard(['ADMIN'])] },
      { path: 'huespedes', component: GuestListComponent },
      { path: 'personal', component: UserListComponent, canActivate: [roleGuard(['ADMIN'])] },
      { path: 'inventario', component: InventoryManagerComponent, canActivate: [roleGuard(['ADMIN'])] },
      { path: 'finanzas', component: DailyReportModalComponent, canActivate: [roleGuard(['ADMIN'])] },
      { path: 'indicadores', component: HotelKpisComponent, canActivate: [roleGuard(['ADMIN'])] },
      { path: 'conciliacion', component: BankReconciliationComponent, canActivate: [roleGuard(['ADMIN'])] },
      { path: 'cierres', component: PeriodCloseComponent, canActivate: [roleGuard(['ADMIN'])] },
      { path: 'bitacora', component: AuditLogComponent, canActivate: [roleGuard(['ADMIN'])] },
    ]
  },
  { path: 'unauthorized', component: UnauthorizedComponent },
  { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
  { path: '**', redirectTo: 'login' }
];