/**
 * UI variant seam (demo build). Replaces `ui-variant.ts` only in the `demo` configuration.
 * It is the `next` variant plus the synthetic-data mock, which answers every request and never forwards one to the network.
 */
import type { HttpInterceptorFn } from '@angular/common/http';
import { demoMockInterceptor } from '../demo/demo-mock.interceptor';

export {
  LoginPageComponent, HomePageComponent, ShellLayoutComponent, UI_MODE, uiChildRoutes, uiProviders
} from './ui-variant.next';

export const uiHttpInterceptors: HttpInterceptorFn[] = [demoMockInterceptor];
