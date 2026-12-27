import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { environment } from '@env/environment';
import { AuthService } from 'core-auth';
import { catchError, throwError } from 'rxjs';

/** Query parameter that makes the login page explain why the session was closed. */
export const ACCESS_REVOKED_REASON = 'acceso-retirado';

/**
 * Closes the session when the gateway answers `ACCESS_REVOKED`: the administrator removed this person's access to the
 * hotel while the session was open. Any other refusal (role, tenant, closed period) leaves the session alone.
 */
export const accessRevokedInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(`${environment.apiUrl_crud}/`)) return next(req);
  const auth = inject(AuthService);
  const router = inject(Router);
  return next(req).pipe(catchError((error: unknown) => {
    if (error instanceof HttpErrorResponse && error.status === 403 && error.error?.code === 'ACCESS_REVOKED') {
      auth.logout();
      void router.navigate(['/login'], { queryParams: { motivo: ACCESS_REVOKED_REASON } });
    }
    return throwError(() => error);
  }));
};
