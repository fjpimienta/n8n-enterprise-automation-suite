import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideClientHydration, withEventReplay } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideLucideIcons } from '@lucide/angular';
import { routes } from './app.routes';
import { ROOM_ICONS } from './site-icons';
import { CHAT_CONFIG_TOKEN, AiService } from 'ui-chat';
import { environment } from '../environments/environment.prod';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    provideHttpClient(),
    provideClientHydration(withEventReplay()),
    provideLucideIcons(...ROOM_ICONS),
    AiService,
    {
      provide: CHAT_CONFIG_TOKEN,
      useValue: {
        apiUrl_ai: environment.apiUrl_ai,
        logoUrl: 'images/logo_hotel_san_jose.png',
        title: 'Asistente Hotel San José',
        primaryColor: '#6c9a40'
      }
    }
  ]
};