import { HttpErrorResponse } from '@angular/common/http';
import { classifyChatFailure, classifyChatResponse } from './chat-delivery.util';
import { isOfflineChatEnabled, OFFLINE_CHAT_ENABLED_COMPANIES } from '../offline-chat.config';

describe('chat delivery classification', () => {
  it('takes only a clear answer of the assistant as delivered', () => {
    expect(classifyChatResponse({ output: 'Listo' })).toEqual({ kind: 'delivered', text: 'Listo' });
    expect(classifyChatResponse({ output: 'Listo', replayed: true }).kind).toBe('delivered');
    for (const body of [null, '', {}, { output: '' }]) expect(classifyChatResponse(body).kind).toBe('unknown');
    for (const body of [{ output: 'x', code: 'CHAT_ERROR' }, { output: 'x', code: 'MESSAGE_UNCONFIRMED' }, { output: 'x', error: true }]) {
      expect(classifyChatResponse(body).kind).toBe('failed');
    }
    expect(classifyChatResponse({ output: 'x', code: 'MESSAGE_IN_PROGRESS' }).kind).toBe('running');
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
  it('is on only for the test companies', () => {
    expect(OFFLINE_CHAT_ENABLED_COMPANIES).toEqual([3, 10]);
  });

  it('is fail-closed', () => {
    expect(isOfflineChatEnabled([7], 7)).toBe(true);
    expect(isOfflineChatEnabled('ALL', 7)).toBe(true);
    expect(isOfflineChatEnabled([7], 8)).toBe(false);
    expect(isOfflineChatEnabled('ALL', null)).toBe(false);
    expect(isOfflineChatEnabled(undefined, 7)).toBe(false);
  });
});
