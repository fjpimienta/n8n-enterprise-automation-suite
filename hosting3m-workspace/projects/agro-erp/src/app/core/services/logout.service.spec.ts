import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AuthService } from 'core-auth';
import { LogoutService } from './logout.service';
import { OfflineSessionService } from './offline-session.service';

describe('LogoutService', () => {
  const session = { graceEnabled: true, online: () => online };
  let online: boolean;
  let auth: { logout: ReturnType<typeof vi.fn> };
  let router: { navigate: ReturnType<typeof vi.fn> };
  let service: LogoutService;

  beforeEach(() => {
    online = true;
    session.graceEnabled = true;
    auth = { logout: vi.fn() };
    router = { navigate: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: Router, useValue: router },
        { provide: OfflineSessionService, useValue: session },
      ],
    });
    service = TestBed.inject(LogoutService);
  });

  it('with a connection logs out at once', () => {
    service.request();
    expect(auth.logout).toHaveBeenCalledOnce();
    expect(router.navigate).toHaveBeenCalledWith(['/login']);
  });

  it('where the window is off, logs out at once even without a connection', () => {
    online = false;
    session.graceEnabled = false;
    service.request();
    expect(auth.logout).toHaveBeenCalledOnce();
  });

  it('without a connection asks first; cancelling keeps the session', () => {
    online = false;
    service.request();
    expect(service.confirming()).toBe(true);
    expect(auth.logout).not.toHaveBeenCalled();
    service.cancel();
    expect(service.confirming()).toBe(false);
    expect(auth.logout).not.toHaveBeenCalled();
    service.request();
    service.confirm();
    expect(auth.logout).toHaveBeenCalledOnce();
    expect(service.confirming()).toBe(false);
  });
});
