import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '@env/environment';
import { TenantService } from 'core-auth';
import { V6_HOTEL_MODELS, gatewayTarget } from './hotel-gateway';
import { hotelGatewayInterceptor } from './hotel-gateway.interceptor';

const V5 = 'https://x.test/webhook/aaa/crud/v5';
const V6 = 'https://x.test/webhook/bbb/crud/v6';
const moved = new Set(['hotel_guests']);

describe('gatewayTarget', () => {
  it('moves only the listed models, with the active company', () => {
    expect(gatewayTarget(`${V5}/hotel_guests`, 1, V5, V6, moved)).toEqual({ url: `${V6}/hotel_guests`, tenant: '1' });
    expect(gatewayTarget(`${V5}/hotel_bookings`, 1, V5, V6, moved)).toBeNull();
    expect(gatewayTarget(`${V5}/hotel_guests_extra`, 1, V5, V6, moved)).toBeNull();
  });

  it('leaves the request on v5 without an active company, without a v6 URL and for any other address', () => {
    for (const tenant of [null, undefined, 0, -1, 1.5, 'x']) expect(gatewayTarget(`${V5}/hotel_guests`, tenant, V5, V6, moved)).toBeNull();
    expect(gatewayTarget(`${V5}/hotel_guests`, 1, V5, '', moved)).toBeNull();
    expect(gatewayTarget(`${V6}/hotel_guests`, 1, V5, V6, moved)).toBeNull();
    expect(gatewayTarget('https://other.test/hotel_guests', 1, V5, V6, moved)).toBeNull();
  });

  it('no model is moved until v6 is published with the hotel tables', () => {
    expect([...V6_HOTEL_MODELS]).toEqual([]);
  });
});

describe('hotelGatewayInterceptor', () => {
  it('does not change any request while the list is empty', () => {
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(withInterceptors([hotelGatewayInterceptor])), provideHttpClientTesting(),
      { provide: TenantService, useValue: { activeTenantId: () => 1 } },
    ] });
    const url = `${environment.apiUrl_crud}/hotel_guests`;
    TestBed.inject(HttpClient).post(url, { operation: 'getall' }).subscribe();
    const req = TestBed.inject(HttpTestingController).expectOne(url);
    expect(req.request.headers.has('x-tenant-id')).toBe(false);
    req.flush({ data: [] });
  });
});
