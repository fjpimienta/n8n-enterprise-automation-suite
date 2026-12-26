import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { LoginComponent } from './login.component';
import { provideTestAuthEnv } from '../../../../../testing/auth-env.testing';

// --- PARCHE MANUAL PARA VITEST/JSDOM ---
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: any) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
});
// ---------------------------------------

describe('LoginComponent', () => {
  let component: LoginComponent;
  let fixture: ComponentFixture<LoginComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [provideTestAuthEnv()]
    })
    .compileComponents();

    fixture = TestBed.createComponent(LoginComponent);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('explains why the session was closed when the access was removed', async () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideTestAuthEnv(), provideRouter([{ path: 'login', component: LoginComponent }])] });
    TestBed.overrideComponent(LoginComponent, { set: { template: '{{ errorMessage() }}', templateUrl: undefined } });
    const harness = await RouterTestingHarness.create();
    const login = await harness.navigateByUrl('/login?motivo=acceso-retirado', LoginComponent);
    expect(login.errorMessage()).toContain('Tu acceso a este hotel fue retirado');
    expect(harness.routeNativeElement?.textContent).toContain('Tu acceso a este hotel fue retirado');
  });
});
