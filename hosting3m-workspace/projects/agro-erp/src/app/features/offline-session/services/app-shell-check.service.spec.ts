import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShellCheckService } from './app-shell-check.service';

const FILES = ['/index.html', '/main-NEW.js', '/chunk-A.js'];
const shell = (version: string) => `ngsw:/:${version}:assets:app-shell:cache`;

describe('AppShellCheckService', () => {
  let saved: Record<string, string[]>;
  let controller: object | null;
  let response: () => Promise<unknown>;

  beforeEach(() => {
    saved = {};
    controller = {};
    response = () => Promise.resolve({ ok: true, json: () => Promise.resolve({ assetGroups: [{ name: 'app-shell', urls: FILES }, { name: 'assets', urls: ['/media/x.woff2'] }] }) });
    vi.stubGlobal('navigator', { serviceWorker: { get controller() { return controller; } } });
    vi.stubGlobal('fetch', () => response());
    vi.stubGlobal('caches', {
      keys: () => Promise.resolve(Object.keys(saved)),
      open: (name: string) => Promise.resolve({ keys: () => Promise.resolve(saved[name].map(path => ({ url: 'https://example.test' + path }))) }),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const check = () => TestBed.inject(AppShellCheckService).check();

  it('is ready only when every file of the published version is saved', async () => {
    saved[shell('v2')] = FILES.slice(0, 2);
    expect(await check()).toBe('downloading');
    saved[shell('v2')] = FILES;
    expect(await check()).toBe('ready');
  });

  it('does not add up the files of two versions', async () => {
    saved[shell('v1')] = ['/index.html', '/chunk-A.js'];
    saved[shell('v2')] = ['/main-NEW.js'];
    expect(await check()).toBe('downloading');
  });

  it('ignores other caches, and a page without an active worker is not ready', async () => {
    saved['ngsw:/:v2:assets:assets:cache'] = FILES;
    expect(await check()).toBe('downloading');
    saved[shell('v2')] = FILES;
    controller = null;
    expect(await check()).toBe('downloading');
  });

  it('cannot tell without a connection', async () => {
    saved[shell('v2')] = FILES;
    response = () => Promise.resolve({ ok: false, status: 504 });
    expect(await check()).toBe('unknown');
    response = () => Promise.reject(new TypeError('Failed to fetch'));
    expect(await check()).toBe('unknown');
  });
});
