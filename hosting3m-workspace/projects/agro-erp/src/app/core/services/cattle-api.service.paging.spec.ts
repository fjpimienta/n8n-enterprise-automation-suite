import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TenantService } from 'core-auth';
import { CattleApiService } from './cattle-api.service';
import { GATEWAY_PAGE_SIZE } from '@shared/utils/gateway-paging.util';

const animals = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => ({ id: `a${from + i}`, created_at: `2026-01-${String(1 + ((from + i) % 28)).padStart(2, '0')}T00:00:00Z` }));

describe('CattleApiService — complete reads past the gateway cap', () => {
  let post: ReturnType<typeof vi.fn>;
  let service: CattleApiService;

  beforeEach(() => {
    post = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: HttpClient, useValue: { post } },
        { provide: TenantService, useValue: { activeTenantId: () => '3' } }
      ]
    });
    service = TestBed.inject(CattleApiService);
  });

  it('reads a second page when the herd fills the first one', async () => {
    post.mockReturnValueOnce(of({ error: false, data: animals(0, GATEWAY_PAGE_SIZE) }))
      .mockReturnValueOnce(of({ error: false, data: animals(GATEWAY_PAGE_SIZE, 7) }));
    const herd = await service.getAllLivestock();
    expect(herd).toHaveLength(GATEWAY_PAGE_SIZE + 7);
    expect(post).toHaveBeenCalledTimes(2);
    const [, secondBody] = post.mock.calls[1];
    expect(secondBody).toMatchObject({ operation: 'getall', tenant_id: 3, limit: GATEWAY_PAGE_SIZE, offset: GATEWAY_PAGE_SIZE, sort_by: 'id' });
  });

  it('a gateway error on any page fails the whole read (no partial herd)', async () => {
    post.mockReturnValueOnce(of({ error: false, data: animals(0, GATEWAY_PAGE_SIZE) }))
      .mockReturnValueOnce(of({ error: true, message: 'boom' }));
    await expect(service.getAllLivestock()).rejects.toThrow('boom');
  });

  it('expenses: one request when the list is short, newest first', async () => {
    post.mockReturnValueOnce(of({ error: false, data: [
      { id: 'e1', created_at: '2026-01-01T00:00:00Z' },
      { id: 'e2', created_at: '2026-02-01T00:00:00Z' }
    ] }));
    const rows = await service.getExpenses();
    expect(rows.map(r => r.id)).toEqual(['e2', 'e1']);
    expect(post).toHaveBeenCalledTimes(1);
  });
});
