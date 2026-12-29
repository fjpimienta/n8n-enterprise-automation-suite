import { InjectionToken } from '@angular/core';
import { CompanyRollout, isCompanyInRollout } from '@core/utils/company-rollout.util';

/** Companies allowed to use the chat outbox: `'ALL'`, or a list of `id_company`. An empty list turns the feature off. */
export type OfflineChatCompanies = CompanyRollout;

/**
 * Rollout switch of the chat outbox. Now ON only for the test companies: 3 (livestock) and 10 (palm). EMPTY = OFF for everybody (the chat behaves exactly as in `ui-chat`).
 * Turning it on is an owner decision: first the test companies only, then `'ALL'`. Turning it off again never
 * deletes messages already saved on a device; they reappear when it is turned back on.
 */
export const OFFLINE_CHAT_ENABLED_COMPANIES: OfflineChatCompanies = [3, 10];

export const OFFLINE_CHAT_COMPANIES = new InjectionToken<OfflineChatCompanies>('OFFLINE_CHAT_COMPANIES', {
  providedIn: 'root',
  factory: () => OFFLINE_CHAT_ENABLED_COMPANIES,
});

/** Fail-closed: anything that is not `'ALL'` or a list containing this company means "off". */
export function isOfflineChatEnabled(companies: OfflineChatCompanies | null | undefined, idCompany: number | null | undefined): boolean {
  return isCompanyInRollout(companies, idCompany);
}
