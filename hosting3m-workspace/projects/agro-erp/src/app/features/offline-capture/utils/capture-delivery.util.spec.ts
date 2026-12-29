import { HttpErrorResponse } from '@angular/common/http';
import { classifyCaptureFailure, classifyCaptureResponse } from './capture-delivery.util';

const answer = (data: unknown) => classifyCaptureResponse({ error: false, data });

describe('capture delivery', () => {
  it('counts as recorded only an explicit answer', () => {
    expect(answer({ status: 'recorded', repeated: true, changed: false })).toEqual({ kind: 'recorded', changed: false });
    for (const res of [null, '', {}, { data: { status: 'recorded' } }, { error: false }, { error: false, data: [{}] }, { error: false, data: { status: 'x' } }]) {
      expect(classifyCaptureResponse(res)).toEqual({ kind: 'unknown' });
    }
  });

  it('error:true with HTTP 200 is a failure with its message', () => {
    expect(classifyCaptureResponse({ error: true, message: 'Detenido', data: { status: 'recorded' } })).toEqual({ kind: 'failed', message: 'Detenido' });
  });

  it('only offers to accept the questions this version knows', () => {
    expect(answer({ status: 'confirm', code: 'OLD_DATE', message: 'm' })).toEqual({ kind: 'question', question: 'OLD_DATE', message: 'm' });
    expect(answer({ status: 'confirm', code: 'NEW', message: 'm' })).toEqual({ kind: 'rejected', message: 'm' });
    expect(answer({ status: 'rejected', message: 'm' })).toEqual({ kind: 'rejected', message: 'm' });
  });

  it('a 4xx was not recorded; no answer or a 5xx is unknown', () => {
    const kind = (status: number) => classifyCaptureFailure(new HttpErrorResponse({ status })).kind;
    expect([400, 401, 403, 429].map(kind)).toEqual(['failed', 'failed', 'failed', 'failed']);
    expect([0, 408, 500, 502, 504].map(kind)).toEqual(Array(5).fill('unknown'));
    expect(classifyCaptureFailure(new Error('timeout')).kind).toBe('unknown');
  });
});
