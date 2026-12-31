import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { environment } from '@env/environment';
import { crudV6Url } from '@features/admin/logic/crud-v6-url';
import { TenantService } from 'core-auth';
import { V6_HOTEL_MODELS, gatewayTarget } from './hotel-gateway';

/**
 * Sends the hotel models already moved to `crud/v6` there, with the active company in `x-tenant-id`. Services keep building the
 * `crud/v5` URL, so moving a model, or taking it back, only changes `V6_HOTEL_MODELS`. It must run after
 * `accessRevokedInterceptor`, which recognizes the gateway by the `crud/v5` URL.
 */
export const hotelGatewayInterceptor: HttpInterceptorFn = (req, next) => {
  const target = gatewayTarget(req.url, inject(TenantService).activeTenantId(), environment.apiUrl_crud, crudV6Url(environment), V6_HOTEL_MODELS);
  return next(target ? req.clone({ url: target.url, setHeaders: { 'x-tenant-id': target.tenant } }) : req);
};
