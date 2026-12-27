import { describe, expect, it } from 'vitest';
import * as classic from './ui-variant';
import * as next from './ui-variant.next';
import * as demo from './ui-variant.next.demo';
import { demoMockInterceptor } from '../demo/demo-mock.interceptor';

// The seam files replace each other at build time, so all three must expose the same names.
const SEAM_EXPORTS = ['HomePageComponent', 'LoginPageComponent', 'ShellLayoutComponent', 'UI_MODE', 'uiChildRoutes', 'uiHttpInterceptors', 'uiProviders'];

describe('ui variant seam', () => {
  it.each([['classic', classic], ['next', next], ['demo', demo]] as const)('the %s variant exports the full seam', (_name, variant) => {
    expect(Object.keys(variant).sort()).toEqual([...SEAM_EXPORTS].sort());
  });

  it('classic: classic mode, no extra routes, interceptors or providers', () => {
    expect(classic.UI_MODE).toBe('classic');
    expect(classic.uiChildRoutes).toEqual([]);
    expect(classic.uiHttpInterceptors).toEqual([]);
    expect(classic.uiProviders).toEqual([]);
  });

  it('next: next mode, the next-only routes, the theme initializer and NO interceptor', () => {
    expect(next.UI_MODE).toBe('next');
    expect(next.uiChildRoutes.map(r => r.path)).toEqual(['limpieza', 'mantenimiento', 'disponibilidad', 'resumen']);
    expect(next.uiProviders).toHaveLength(1);
    expect(next.uiHttpInterceptors).toEqual([]);
  });

  it('demo: the same next screens, routes and providers, plus exactly the mock interceptor', () => {
    expect(demo.UI_MODE).toBe('next');
    expect(demo.uiChildRoutes).toBe(next.uiChildRoutes);
    expect(demo.uiProviders).toBe(next.uiProviders);
    expect(demo.HomePageComponent).toBe(next.HomePageComponent);
    expect(demo.LoginPageComponent).toBe(next.LoginPageComponent);
    expect(demo.ShellLayoutComponent).toBe(next.ShellLayoutComponent);
    expect(demo.uiHttpInterceptors).toEqual([demoMockInterceptor]);
  });

  it('the next variant uses components other than the classic ones', () => {
    expect(next.HomePageComponent).not.toBe(classic.HomePageComponent);
    expect(next.LoginPageComponent).not.toBe(classic.LoginPageComponent);
    expect(next.ShellLayoutComponent).not.toBe(classic.ShellLayoutComponent);
  });
});
