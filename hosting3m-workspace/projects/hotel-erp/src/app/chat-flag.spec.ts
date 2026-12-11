import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from 'core-auth';
import { AiChatComponent } from 'ui-chat';
import { describe, expect, it } from 'vitest';
import { AppComponent } from './app.component';
import { isChatEnabled } from './chat-flag';

@Component({ selector: 'lib-ai-chat', standalone: true, template: '<div class="chat-stub"></div>' })
class ChatStubComponent {}

describe('isChatEnabled (the chatEnabled key of the environment file)', () => {
  it('hides the chat only for an explicit false', () => {
    expect(isChatEnabled({ chatEnabled: false })).toBe(false);
  });

  it.each([{}, { chatEnabled: true }, { chatEnabled: undefined }, { chatEnabled: null }, { chatEnabled: 'false' }, { chatEnabled: 0 }])(
    'keeps the chat for %j',
    env => expect(isChatEnabled(env)).toBe(true)
  );
});

describe('the repository environment files', () => {
  it('keep the chat visible in the demo and in the template', async () => {
    expect(isChatEnabled((await import('../environments/environment.demo')).environment)).toBe(true);
    expect(isChatEnabled((await import('../environments/environment.example')).environment)).toBe(true);
  });
});

describe('AppComponent chat widget', () => {
  function render(authenticated: boolean, chatEnabled: boolean): HTMLElement {
    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [provideRouter([]), { provide: AuthService, useValue: { isAuthenticated: () => authenticated } }]
    });
    TestBed.overrideComponent(AppComponent, { remove: { imports: [AiChatComponent] }, add: { imports: [ChatStubComponent] } });
    const fixture = TestBed.createComponent(AppComponent);
    (fixture.componentInstance as { chatEnabled: boolean }).chatEnabled = chatEnabled;
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('renders the widget for a signed-in user when the flag is on', () => {
    expect(render(true, true).querySelector('lib-ai-chat')).toBeTruthy();
  });

  it('does not render the widget at all when the flag is false', () => {
    expect(render(true, false).querySelector('lib-ai-chat')).toBeNull();
  });

  it('does not render the widget before sign-in, whatever the flag says', () => {
    expect(render(false, true).querySelector('lib-ai-chat')).toBeNull();
  });
});
