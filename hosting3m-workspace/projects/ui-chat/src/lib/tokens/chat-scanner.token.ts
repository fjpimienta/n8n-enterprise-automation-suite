import { InjectionToken } from '@angular/core';
import { ChatScanner } from '../interfaces/chat-scanner';

/** Optional. Without it the chat shows no reader controls. */
export const CHAT_SCANNER_TOKEN = new InjectionToken<ChatScanner>('CHAT_SCANNER_TOKEN');
