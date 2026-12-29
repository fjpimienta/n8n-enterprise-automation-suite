import { InjectionToken } from '@angular/core';
import { AuthEnvironmentConfig } from 'core-auth';
import { CompanyRollout, isCompanyInRollout } from '@core/utils/company-rollout.util';
import { isClockRolledBack } from '@core/utils/clock-guard.util';

/** Offline window after the 8 h token expires: 16 h, so 24 h in total since the login (owner decision, #1087). */
export const OFFLINE_GRACE_MS = 16 * 60 * 60 * 1000;

/**
 * Rollout switch of the offline window with PIN (#1087, phase 3). ON only for the test companies: 3 (livestock) and 10 (palm). EMPTY = OFF for everybody: no PIN, no unlock screen, and the
 * offline copy is wiped when the token expires. Adding a company is an owner decision.
 */
export const OFFLINE_GRACE_ENABLED_COMPANIES: CompanyRollout = [3, 10];

export const OFFLINE_GRACE_COMPANIES = new InjectionToken<CompanyRollout>('OFFLINE_GRACE_COMPANIES', {
  providedIn: 'root',
  factory: () => OFFLINE_GRACE_ENABLED_COMPANIES,
});

/** agro-erp has never sent a `system_id`. */
type BaseEnvConfig = Omit<AuthEnvironmentConfig, 'system_id' | 'offlineGraceMs'>;

/** `offlineGraceMs` depends on the ACTIVE company; `offlineGraceConfigured` says whether any company uses the window. */
export type OfflineGraceEnvConfig = BaseEnvConfig & { readonly offlineGraceMs: number | undefined; readonly offlineGraceConfigured: boolean };

/**
 * core-auth reads `offlineGraceMs` every time it classifies the session, so a getter is enough to turn the window on per
 * company without changing the library. Fail-closed: no active company, or a clock set back, means no window.
 */
export function withOfflineGrace(
  base: BaseEnvConfig,
  companies: CompanyRollout,
  activeCompany: () => number | null | undefined,
): OfflineGraceEnvConfig {
  return {
    ...base,
    offlineGraceConfigured: companies === 'ALL' || (Array.isArray(companies) && companies.length > 0),
    get offlineGraceMs(): number | undefined {
      return isCompanyInRollout(companies, activeCompany()) && !isClockRolledBack() ? OFFLINE_GRACE_MS : undefined;
    },
  };
}
