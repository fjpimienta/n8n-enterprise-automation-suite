import {
  ApplicationConfig,
  inject,
  isDevMode,
  provideAppInitializer,
  provideZonelessChangeDetection,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideServiceWorker } from '@angular/service-worker';

import { routes } from './app.routes';
import { environment } from '@env/environment';
import { purgeLegacySwCaches } from '@core/utils/legacy-sw-cache.util';
import { wireOfflineLogoutWipe } from '@core/utils/offline-logout-wipe.util';
import { wireComplianceSessionReset } from '@core/utils/compliance-session-reset.util';
import { wirePinLogoutWipe } from '@core/utils/pin-logout-wipe.util';
import { startOfflineSessionWatch } from '@core/utils/offline-session-watch.util';
import { startOfflineExpiryWatch } from '@core/utils/offline-expiry-watch.util';
import { wireLoginIdentityWipe } from '@core/utils/login-identity-wipe.util';
import { offlineGraceGuard } from '@core/interceptors/offline-grace.interceptor';
import { graceAuthInterceptor } from '@core/interceptors/grace-auth.interceptor';
import { OFFLINE_GRACE_COMPANIES, withOfflineGrace } from '@core/config/offline-grace.config';
import { startClockGuard } from '@core/utils/clock-guard-watch.util';
import { AUTH_ENV_CONFIG, TenantService, tenantInterceptor } from 'core-auth';

// ✅ 1. Importar el Token y el Servicio desde la librería ui-chat
import { AiService, CHAT_CONFIG_TOKEN, CHAT_SCANNER_TOKEN } from 'ui-chat';
import { RfidScannerService } from 'ui-rfid-scanner';
import { OfflineChatService } from '@features/offline-chat/services/offline-chat.service';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZonelessChangeDetection(),
    provideRouter(routes),
    provideHttpClient(
      withInterceptors([offlineGraceGuard, graceAuthInterceptor, tenantInterceptor]),
    ),

    // PWA app shell (Refs #1087): Angular's service worker, production builds only. It caches the
    // app shell and chunks; it does NOT cache gateway data (offline data is phase 1b).
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:30000',
    }),
    // Drop the cache of the retired hand-written worker (see public/sw.js).
    provideAppInitializer(() => {
      void purgeLegacySwCaches();
    }),
    // Wipe the offline read cache when the session ends (Refs #1087).
    provideAppInitializer(() => wireOfflineLogoutWipe()),
    // Compliance state is cleared on logout and on every tenant change, and reloads for the new tenant (#1109).
    provideAppInitializer(() => wireComplianceSessionReset()),
    // PIN records are deleted on logout too (separate database, #1087 phase 1b-iii-b).
    provideAppInitializer(() => wirePinLogoutWipe()),
    // A login as a different (or unknown) user wipes the offline copy; the same user keeps it.
    provideAppInitializer(() => wireLoginIdentityWipe()),
    // Re-checks the session (no HTTP) so an open app re-locks when it enters grace.
    provideAppInitializer(() => startOfflineSessionWatch()),
    // Notices a device clock set back, which would stretch the offline window. Runs before the expiry check.
    provideAppInitializer(() => startClockGuard()),
    // Wipes the offline copies once the stored token is past its grace window, in production too (#1087, 1b-iii-c).
    provideAppInitializer(() => startOfflineExpiryWatch()),

    // Configuración de la librería core-auth
    {
      provide: AUTH_ENV_CONFIG,
      useFactory: () => {
        const tenants = inject(TenantService);
        return withOfflineGrace({
          apiUrl_crud: environment.apiUrl_crud,
          apiUrl_token: environment.apiUrl_token,
          apiUrl_ai: environment.apiUrl_ai,
          apiUrl_upload: environment.apiUrl_upload,
        }, inject(OFFLINE_GRACE_COMPANIES), () => tenants.activeTenantId());
      },
    },

    // 🚀 2. Registrar el Servicio y Proveer el Token para ui-chat
    // Same contract as AiService; adds saved messages without connection only where offline-chat.config.ts enables it.
    { provide: AiService, useExisting: OfflineChatService },
    {
      provide: CHAT_CONFIG_TOKEN,
      useValue: {
        apiUrl_ai: environment.apiUrl_ai, // Asegúrate que esta variable exista en environment.ts
        logoUrl: 'assets/images/logo_agroerp.png',
        title: 'Asistente IA - Agro ERP',
        primaryColor: '#6c9a40', // Verde para el AGRO ERP
        attachments: { enabled: true }, // CFDI invoice upload; set to false to disable
      },
    },
    // ear-tag reader (Web Serial): the chat only receives the scanned text; the tenant never travels with it
    { provide: CHAT_SCANNER_TOKEN, useExisting: RfidScannerService },
  ],
};
