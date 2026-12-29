import { HttpErrorResponse } from '@angular/common/http';
import { classifyChatFailure, classifyChatResponse } from './chat-delivery.util';
import { isOfflineChatEnabled, OFFLINE_CHAT_ENABLED_COMPANIES } from '../offline-chat.config';

describe('chat delivery classification', () => {
  it('takes only a clear answer of the assistant as delivered', () => {
    expect(classifyChatResponse({ output: 'Listo' })).toEqual({ kind: 'delivered', text: 'Listo' });
    for (const body of [null, '', {}, { output: '' }, { output: 'x', code: 'CHAT_ERROR' }, { output: 'x', error: true }]) {
      expect(classifyChatResponse(body).kind).toBe('unknown');
    }
  });

  it('knows a company refusal happened before the assistant ran', () => {
    expect(classifyChatResponse({ output: 'x', code: 'TENANT_FORBIDDEN' })).toEqual({ kind: 'not-sent', text: 'x' });
  });

  it('treats lost answers and server failures as unknown, and 4xx as not sent', () => {
    const kind = (status: number) => classifyChatFailure(new HttpErrorResponse({ status })).kind;
    expect([0, 408, 500, 502, 524].map(kind)).toEqual(Array(5).fill('unknown'));
    expect([401, 403, 404].map(kind)).toEqual(Array(3).fill('not-sent'));
    expect(classifyChatFailure(new Error('x')).kind).toBe('unknown');
  });
});

describe('offline chat switch', () => {
  it('ships turned off for every company', () => {
    expect(OFFLINE_CHAT_ENABLED_COMPANIES).toEqual([]);
  });

  it('is fail-closed', () => {
    expect(isOfflineChatEnabled([7], 7)).toBe(true);
    expect(isOfflineChatEnabled('ALL', 7)).toBe(true);
    expect(isOfflineChatEnabled([7], 8)).toBe(false);
    expect(isOfflineChatEnabled('ALL', null)).toBe(false);
    expect(isOfflineChatEnabled(undefined, 7)).toBe(false);
  });
});
