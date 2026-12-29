import { InjectionToken } from '@angular/core';
import { CompanyRollout } from '@core/utils/company-rollout.util';

/**
 * Companies whose palm counts and expenses can be captured without a connection: `'ALL'`, or a list of `id_company`. EMPTY = OFF (the
 * screens work exactly as before). Now ON only for the test companies 3 and 10; extending it is an owner decision. It needs
 * migration 130 and its gateway entry. Turning it off never deletes records already saved on a device.
 */
export const OFFLINE_CAPTURE_ENABLED_COMPANIES: CompanyRollout = [3, 10];

export const OFFLINE_CAPTURE_COMPANIES = new InjectionToken<CompanyRollout>('OFFLINE_CAPTURE_COMPANIES', {
  providedIn: 'root',
  factory: () => OFFLINE_CAPTURE_ENABLED_COMPANIES,
});
