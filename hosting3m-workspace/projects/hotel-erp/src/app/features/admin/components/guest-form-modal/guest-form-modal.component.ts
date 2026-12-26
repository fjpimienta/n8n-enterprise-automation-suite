import { Component, effect, input, model, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { GuestCard, realDoc, realEmail } from '../../logic/guest-directory';

@Component({
  selector: 'app-guest-form-modal',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './guest-form-modal.component.html',
  styleUrl: './guest-form-modal.component.css',
})
export class GuestFormModalComponent {
  isOpen = input.required<boolean>();
  selectedGuest = input<any>(null);
  guestData = model.required<any>();
  saving = input(false);
  serverError = input('');
  /** Registered people that look like the one being captured. */
  similar = input<readonly GuestCard[]>([]);

  onClose = output<void>();
  onSave = output<void>();
  /** The person chose a registered guest instead of creating another record. */
  openExisting = output<GuestCard>();

  readonly formError = signal('');

  constructor() {
    // On opening: hide the internal placeholders of e-mail and document.
    effect(() => {
      if (!this.isOpen()) return;
      untracked(() => {
        const data = this.guestData();
        this.formError.set('');
        if (data) this.guestData.set({ ...data, email: realEmail(data.email), doc_id: realDoc(data.doc_id) });
      });
    });
  }

  set(field: string, value: unknown): void {
    this.formError.set('');
    this.guestData.set({ ...this.guestData(), [field]: value });
  }

  submit(): void {
    if (this.saving()) return;
    const data = this.guestData();
    const email = String(data?.email ?? '').trim();
    if (!String(data?.full_name ?? '').trim()) { this.formError.set('Escribe el nombre del huésped.'); return; }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { this.formError.set('Revisa el correo: no parece válido.'); return; }
    this.formError.set('');
    this.onSave.emit();
  }
}
