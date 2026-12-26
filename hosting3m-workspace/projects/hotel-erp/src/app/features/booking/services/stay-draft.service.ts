import { Injectable, signal } from '@angular/core';

/** Dates chosen in "Disponibilidad" for a new reservation; the reservation form takes them once and clears them. */
@Injectable({ providedIn: 'root' })
export class StayDraftService {
  readonly dates = signal<{ start: string; end: string } | null>(null);
}
