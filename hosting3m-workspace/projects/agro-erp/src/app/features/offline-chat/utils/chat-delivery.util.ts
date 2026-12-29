import { HttpErrorResponse } from '@angular/common/http';

/**
 * - `delivered`: the assistant answered.
 * - `not-sent`: the server refused the request before running the assistant. Safe to send again.
 * - `unknown`: it may have been processed (lost answer, server failure). Must not be resent automatically.
 */
export type ChatDelivery = { kind: 'delivered'; text: string } | { kind: 'not-sent' | 'unknown'; text: string | null };

/** Codes the chat workflow answers BEFORE the assistant runs. Any other `code` means the assistant failed midway. */
const REFUSED_BEFORE_RUNNING = ['TENANT_FORBIDDEN'];

/** The gateway answers failures as HTTP 200, so the body decides, never the status alone. */
export function classifyChatResponse(body: unknown): ChatDelivery {
  if (!body || typeof body !== 'object') return { kind: 'unknown', text: null };
  const { output, code, error, message } = body as Record<string, unknown>;
  const text = typeof output === 'string' && output.trim() ? output : null;
  if (error) return { kind: 'unknown', text: text ?? (typeof message === 'string' && message.trim() ? message : null) };
  if (code) return { kind: REFUSED_BEFORE_RUNNING.includes(String(code)) ? 'not-sent' : 'unknown', text };
  return text ? { kind: 'delivered', text } : { kind: 'unknown', text: null };
}

/** 4xx: refused before the workflow ran. Status 0, 5xx and gateway timeouts leave the result unknown. */
export function classifyChatFailure(err: unknown): ChatDelivery {
  const refused = err instanceof HttpErrorResponse && err.status >= 400 && err.status < 500 && err.status !== 408;
  return { kind: refused ? 'not-sent' : 'unknown', text: null };
}
