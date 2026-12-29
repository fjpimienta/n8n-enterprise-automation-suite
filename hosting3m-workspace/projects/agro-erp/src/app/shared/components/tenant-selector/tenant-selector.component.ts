import { Component, computed, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router'; // 🚀 IMPORTANTE: Agregar Router
import { TenantService } from 'core-auth';
import { OFFLINE_GRACE_COMPANIES } from '@core/config/offline-grace.config';
import { OfflineSessionService } from '@core/services/offline-session.service';
import { isCompanyInRollout } from '@core/utils/company-rollout.util';
import { dashboardRouteFor } from '@shared/utils/business-domain.util';

@Component({
  selector: 'app-tenant-selector',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './tenant-selector.component.html'
})
export class TenantSelectorComponent implements OnInit {
  public tenantService = inject(TenantService);
  private router = inject(Router); // 🚀 Inyectar el Router
  private session = inject(OfflineSessionService);
  private graceCompanies = inject(OFFLINE_GRACE_COMPANIES);

  /** In the offline window only companies that use it can be opened: switching to another one would end the session. */
  readonly tenants = computed(() => {
    const all = this.tenantService.availableTenants();
    if (this.session.state() !== 'grace') return all;
    return all.filter(t => isCompanyInRollout(this.graceCompanies, t.id_company));
  });

  ngOnInit() {
    if (this.tenantService.availableTenants().length === 0) {
      console.warn('⚠️ [TenantSelector] Estado vacío detectado. Sincronizando con persistencia...');
    }
  }

  // 🛡️ Procesa el cambio de contexto de rancho y redirige
  onSelect(tenantId: any) {
    const id = Number(tenantId);
    const tenant = this.tenants().find(t => t.id_company === id);

    if (tenant) {
      this.tenantService.setActiveTenant(tenant);

      // Each company lands on the dashboard of its own business domain.
      this.router.navigate([dashboardRouteFor(tenant)]);
    }
  }
}