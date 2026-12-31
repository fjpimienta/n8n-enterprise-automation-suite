import { ApplicationConfig, provideZonelessChangeDetection } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';

import { routes } from './app.routes';
import { environment } from '@env/environment';
import { AiService, CHAT_CONFIG_TOKEN } from 'ui-chat';

// 🚀 IMPORTS ESTRICTOS DE LA LIBRERÍA
import { AUTH_ENV_CONFIG, authInterceptor } from 'core-auth';
import { uiHttpInterceptors, uiProviders } from './ui-variant/ui-variant';
import { accessRevokedInterceptor } from '@core/auth/access-revoked.interceptor';
import { hotelGatewayInterceptor } from '@core/gateway/hotel-gateway.interceptor';
import { BRAND } from './brand/brand';
import './core/locale/date-locale'; // registers the es-MX locale data once (see that file)

export const appConfig: ApplicationConfig = {
  providers: [
    provideZonelessChangeDetection(),
    provideRouter(routes),
    provideHttpClient(withInterceptors([authInterceptor, accessRevokedInterceptor, hotelGatewayInterceptor, ...uiHttpInterceptors])),

    // 🚀 INYECCIÓN DE CONTEXTO MULTI-TENANT
    {
      provide: AUTH_ENV_CONFIG,
      useValue: {
        apiUrl_crud: environment.apiUrl_crud,
        apiUrl_token: environment.apiUrl_token,
        system_id: 'hotel_dashboard',
        apiUrl_upload: environment.apiUrl_upload
      }
    },

    ...uiProviders,

    AiService,
    {
      provide: CHAT_CONFIG_TOKEN,
      useValue: {
        apiUrl_ai: environment.apiUrl_ai,
        logoUrl: BRAND.chatLogoPath,
        title: BRAND.chatTitle,
        primaryColor: BRAND.chatColor
      }
    }
  ]
};