import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AuthService } from 'core-auth';
import { AiChatComponent } from 'ui-chat';
import { environment } from '@env/environment';
import { isChatEnabled } from './chat-flag';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, AiChatComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css'
})
export class AppComponent {
  authService = inject(AuthService);
  title = 'Hotel Manager';
  /** `false` only when the deployment's environment file sets `chatEnabled: false`. */
  readonly chatEnabled = isChatEnabled(environment);
}