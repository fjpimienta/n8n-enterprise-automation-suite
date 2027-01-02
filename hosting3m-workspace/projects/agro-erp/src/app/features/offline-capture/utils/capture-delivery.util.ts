import { HttpErrorResponse } from '@angular/common/http';
import { friendlyGatewayError } from '@features/agriculture/utils/agri.util';
import { CaptureQuestion } from '../models/capture.model';

const QUESTIONS: readonly string[] = ['OLD_DATE', 'POSSIBLE_DUPLICATE', 'COUNT_CHANGED', 'ANIMAL_LEFT'] satisfies CaptureQuestion[];
const DENIED = 'El servidor no aceptó tu sesión para esta empresa. Inicia sesión otra vez.';

export type CaptureDelivery =
  | { kind: 'recorded'; changed: boolean | null }
  | { kind: 'question'; question: CaptureQuestion; message: string }
  /** `failed` = the server answered with an error, `rejected` = its rules refused the data. In both, nothing was recorded. */
  | { kind: 'rejected' | 'failed'; message: string }
  /** No usable answer: it may have been recorded. */
  | { kind: 'unknown' };

/** Fail-closed reading of sp_offline_capture: only `error: false` with status `recorded` counts as recorded. */
export function classifyCaptureResponse(res: unknown): CaptureDelivery {
  const body = res as { error?: unknown; message?: unknown; data?: Record<string, unknown> | null } | null;
  if (body?.error === true) return { kind: 'failed', message: friendlyGatewayError(String(body.message ?? '')) };
  const data = body?.error === false && body.data && typeof body.data === 'object' ? body.data : null;
  const message = typeof data?.['message'] === 'string' ? data['message'] : '';
  switch (data?.['status']) {
    case 'recorded': return { kind: 'recorded', changed: typeof data['changed'] === 'boolean' ? data['changed'] : null };
    case 'confirm':
      return QUESTIONS.includes(String(data['code'])) && message
        ? { kind: 'question', question: data['code'] as CaptureQuestion, message }
        : { kind: 'rejected', message: message || 'Actualiza la app para enviar este registro.' };
    case 'rejected': return { kind: 'rejected', message: message || 'El servidor no aceptó el registro.' };
    default: return { kind: 'unknown' };
  }
}

/** A 4xx answer was refused before writing. No answer or a 5xx says nothing about the record. */
export function classifyCaptureFailure(err: unknown): CaptureDelivery {
  if (!(err instanceof HttpErrorResponse) || err.status < 400 || err.status >= 500 || err.status === 408) return { kind: 'unknown' };
  if (err.status === 401 || err.status === 403) return { kind: 'failed', message: DENIED };
  return { kind: 'failed', message: 'El servidor no aceptó el envío. Inténtalo más tarde.' };
}
