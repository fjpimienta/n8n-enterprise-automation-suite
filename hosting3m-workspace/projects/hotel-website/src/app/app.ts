import { Component, OnInit, computed, inject, signal, PLATFORM_ID } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { AiChatComponent } from 'ui-chat';
import { environment } from '../environments/environment';

const SEARCH_FAILED = 'No pudimos consultar la disponibilidad. Intenta de nuevo o escríbenos por WhatsApp.';
const PHONE = '529931092457';

interface RoomType {
  /** Text that identifies the type in `hotel_rooms.type`, in lower case. */
  key: string;
  name: string;
  bed: string;
  icon: string;
  /** MXN per night, taxes included. The booking flow uses the rate of Hotel ERP, taxes included too. */
  price: number;
  minGuests: number;
  /** People the rate includes. Same number as the base of "Upsert Guest & Book" in n8n: change both. */
  baseGuests: number;
  /** People that fit when the extra ones are paid. */
  maxGuests: number;
}

// Also in "Upsert Guest & Book" in n8n: change both.
const EXTRA_PERSON = 100;

const CHECKIN_HOUR = 15;

// People and rates given by the owner. Every amount, here and in Hotel ERP, already includes IVA 16% and lodging tax (ISH) 2%
// (owner, 2026-12-27): never add taxes on top, with or without an invoice.
export const ROOM_TYPES: readonly RoomType[] = [
  { key: 'sencilla', name: 'Matrimonial', bed: 'Una cama matrimonial', icon: 'user', price: 500, minGuests: 1, baseGuests: 2, maxGuests: 3 },
  { key: 'king', name: 'King Size', bed: 'Una cama King Size', icon: 'crown', price: 600, minGuests: 1, baseGuests: 3, maxGuests: 4 },
  { key: 'doble', name: 'Doble', bed: 'Dos camas matrimoniales', icon: 'users', price: 700, minGuests: 2, baseGuests: 4, maxGuests: 6 },
  { key: 'triple', name: 'Triple', bed: 'La de mayor capacidad', icon: 'bed-double', price: 900, minGuests: 3, baseGuests: 6, maxGuests: 8 },
];

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule, AiChatComponent],
  templateUrl: './app.html'
})
export class App implements OnInit {
  // The public reviews endpoint is not available for anonymous visitors yet.
  readonly reviewsEnabled = false;
  // Off switch of online booking: when false the page offers only WhatsApp and never calls n8n.
  readonly bookingEnabled: boolean = true;
  // The current chat is obsolete and will be replaced: it cannot send messages from this site.
  readonly chatEnabled = false;

  private http = inject(HttpClient);
  private isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private apiUrl_public = environment.apiUrl_public;
  private apiUrl_crud = environment.apiUrl_crud; // Agregado para el MetaCRUD

  readonly roomTypes = ROOM_TYPES;
  readonly partySizes = [1, 2, 3, 4, 5, 6];
  readonly extraPerson = EXTRA_PERSON;
  // The hotel's Google listing.
  readonly directionsUrl = 'https://share.google/VupNFqDvG3w8TllGU';

  // How many people travel: suggests a room and hides the ones where they do not fit.
  travelers = signal(2);
  /** The cheapest room for the party. */
  suggestedRoom = computed(() => ROOM_TYPES
    .filter((room) => this.travelers() >= room.minGuests && this.travelers() <= room.baseGuests)
    .reduce((best, room) => (room.price < best.price ? room : best)));

  readonly services = [
    { icon: 'moon', name: 'Llega a cualquier hora', detail: 'Recibimos huéspedes las 24 horas' },
    { icon: 'car', name: 'Estacionamiento techado', detail: 'Con lugares limitados' },
    { icon: 'snowflake', name: 'Aire acondicionado', detail: 'En las 18 habitaciones' },
    { icon: 'sparkles', name: 'Limpieza diaria', detail: 'Y atención en recepción' },
    { icon: 'receipt', name: 'Factura', detail: 'Sin costo extra' },
  ];

  // From 6 (6:00 a. m.) to 29 (5:00 a. m. of the next day): sets the light of the mural. Not part of the booking.
  arrivalHour = signal(17);
  private arrivalChosen = signal(false);
  arrivalClock = computed(() => {
    const hour = this.arrivalHour() % 24;
    return `${hour % 12 || 12}:00 ${hour < 12 ? 'a. m.' : 'p. m.'}`;
  });
  beforeCheckin = computed(() => this.arrivalHour() < CHECKIN_HOUR);
  /** 0 with full daylight, 0.6 at night. */
  nightOpacity = computed(() => {
    const daylight = Math.max(0, Math.sin(((this.arrivalHour() - 5.5) / 13.5) * Math.PI));
    return Number((0.6 * (1 - Math.min(1, daylight * 1.6))).toFixed(2));
  });

  bookingStep = signal<1 | 2 | 3>(1);
  isSearching = signal(false);
  isSubmitting = signal(false);

  formStatus = signal<'idle' | 'success' | 'invalid' | 'sold_out' | 'email_not_sent' | 'error'>('idle');
  // Reason the server gave for a rejected request (HTTP 400).
  formMessage = signal('');
  // Set only when the booking was stored.
  bookingId = signal<number | null>(null);
  searchError = signal('');

  dates = { checkin: '', checkout: '' };
  guest = { name: '', email: '', phone: '', guests: 2 };

  availableRoomTypes = signal<any[]>([]);
  selectedRoomType = signal<any | null>(null);
  /** Free rooms where the whole party fits: first the ones without extra people, then by rate. */
  fittingRooms = computed(() => this.availableRoomTypes()
    .filter((room) => !(room.maxGuests < this.travelers()))
    .sort((a, b) => this.extraFor(a) - this.extraFor(b) || a.price - b.price));

  // --- RESEÑAS DINÁMICAS (n8n DB) ---
  dbReviews = signal<any[]>([]);
  // --- ESTADO PARA EL MODAL DE RESEÑAS ---
  showReviewModal = signal(false);
  isSubmittingReview = signal(false);
  reviewForm = { guest_name: '', rating: 5, review_text: '' };

  // --- MÉTODOS DEL MODAL ---
  openReviewModal() {
    if (!this.reviewsEnabled) return;

    this.showReviewModal.set(true);
  }

  closeReviewModal() {
    this.showReviewModal.set(false);
    this.reviewForm = { guest_name: '', rating: 5, review_text: '' }; // Limpiar form
  }

  setRating(stars: number) {
    this.reviewForm.rating = stars;
  }

  // --- CARGA DE RESEÑAS DESDE n8n MetaCRUD ---
  loadDbReviews() {
    const url = `${this.apiUrl_crud}/hotel_reviews`;
    const payload = { operation: 'getall' };

    this.http.post(url, payload).subscribe({
      next: (res: any) => {
        if (!res) return; // 🚀 FIX: Escudo anti-null

        const data = res?.data || res; // 🚀 FIX: Lectura segura

        if (Array.isArray(data)) {
          const validReviews = data.filter((r: any) => r.is_approved === true && r.guest_name && r.review_text && r.review_text.trim() !== '');
          this.dbReviews.set(validReviews.slice(0, 3));
        }
      },
      error: (err) => {
        console.error('❌ Error crítico descargando reseñas desde n8n:', err);
      }
    });
  }

  submitReview() {
    if (!this.reviewsEnabled) return;

    if (!this.reviewForm.guest_name || !this.reviewForm.review_text) return;

    this.isSubmittingReview.set(true);

    const payload = {
      operation: 'insert',
      fields: {
        guest_name: this.reviewForm.guest_name,
        rating: this.reviewForm.rating,
        review_text: this.reviewForm.review_text,
        is_approved: false
      }
    };

    const url = `${this.apiUrl_crud}/hotel_reviews`;

    this.http.post(url, payload).subscribe({
      next: (res: any) => {
        // console.log('✅ MetaCRUD Respondió (POST):', res);
        this.isSubmittingReview.set(false);
        this.closeReviewModal();
        alert('¡Gracias por tu reseña! Ha sido enviada a moderación y pronto aparecerá en la página.');
      },
      error: (err) => {
        // console.error('❌ Error enviando reseña hacia n8n:', err);
        this.isSubmittingReview.set(false);
        alert('Hubo un error al enviar tu reseña. Por favor, intenta de nuevo.');
      }
    });
  }

  // Today at the hotel: the UTC day is already tomorrow after 18:00 in Mexico City.
  minDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

  get minCheckout(): string {
    const day = new Date(`${this.dates.checkin || this.minDate}T00:00:00Z`);
    if (Number.isNaN(day.getTime())) return this.minDate;
    day.setUTCDate(day.getUTCDate() + 1);
    return day.toISOString().slice(0, 10);
  }

  get guestOptions(): number[] {
    const room = this.selectedRoomType();
    if (!room) return [1, 2];
    return Array.from({ length: room.maxGuests }, (_, i) => i + 1);
  }

  get extraGuestsCount(): number {
    const room = this.selectedRoomType();
    if (!room) return 0;
    const selectedGuests = Number(this.guest.guests) || 1;
    return Math.max(0, selectedGuests - room.baseGuests);
  }

  get currentTotalPerNight(): number {
    const room = this.selectedRoomType();
    if (!room) return 0;
    return room.price + (this.extraGuestsCount * EXTRA_PERSON);
  }

  get nights(): number {
    const ms = Date.parse(`${this.dates.checkout}T00:00:00Z`) - Date.parse(`${this.dates.checkin}T00:00:00Z`);
    return Number.isFinite(ms) && ms > 0 ? Math.round(ms / 86400000) : 0;
  }

  // Same rule as "Upsert Guest & Book" in n8n, which stores the total and writes it in the e-mail.
  get stayTotal(): number {
    return this.nights * this.currentTotalPerNight;
  }

  /** People above the ones the rate of `room` includes, for the party being asked about. */
  extraFor(room: any): number {
    return Math.max(0, this.travelers() - room.baseGuests) || 0;
  }

  setArrivalHour(hour: string) {
    this.arrivalHour.set(Number(hour));
    this.arrivalChosen.set(true);
  }

  /** `1200` as `$1,200`. */
  money(amount: number): string {
    return '$' + Number(amount).toLocaleString('en-US');
  }

  people(count: number): string {
    return `${count} ${count === 1 ? 'persona' : 'personas'}`;
  }

  whatsapp(message: string): string {
    return `https://wa.me/${PHONE}?text=${encodeURIComponent(message)}`;
  }

  get askForRoomUrl(): string {
    const room = this.suggestedRoom();
    const arrival = this.arrivalChosen() ? ` Llegaría alrededor de ${this.arrivalClock().startsWith('1:') ? 'la' : 'las'} ${this.arrivalClock()}` : '';
    return this.whatsapp(`Hola, voy de paso. ¿Tienen una habitación ${room.name} para ${this.people(this.travelers())}? Vi la tarifa de ${this.money(room.price)} MXN por noche.${arrival}`);
  }

  /** `2027-01-31` as `31/01/2027`. */
  showDay(day: string): string {
    return day.split('-').reverse().join('/');
  }

  ngOnInit() {
    // The page is prerendered at build time: never call the API from the build.
    if (this.reviewsEnabled && this.isBrowser) {
      this.loadDbReviews();
    }
  }

  searchAvailability() {
    if (!this.bookingEnabled) return;

    this.searchError.set('');
    if (!this.dates.checkin || !this.dates.checkout) return;
    // Date inputs accept typed values outside [min]. YYYY-MM-DD compares correctly as text.
    if (this.dates.checkin < this.minDate) {
      this.searchError.set('La fecha de llegada ya pasó.');
      return;
    }
    if (this.dates.checkout <= this.dates.checkin) {
      this.searchError.set('La salida debe ser después de la llegada.');
      return;
    }
    this.isSearching.set(true);

    const payload = { checkin: this.dates.checkin, checkout: this.dates.checkout };

    this.http.post(`${this.apiUrl_public}/availability`, payload).subscribe({
      next: (res: any) => {
        // A failed n8n execution answers HTTP 200 with an empty body: that is an error, not "no rooms".
        if (res?.status === 'success' && Array.isArray(res.data)) {

          const mappedRooms = res.data.map((room: any) => {
            const known = ROOM_TYPES.find((type) => room.type.toLowerCase().includes(type.key));
            return {
              id: room.type,
              name: known?.name ?? room.type,
              desc: known?.bed ?? '',
              price: parseFloat(room.price),
              icon: known?.icon ?? 'bed',
              availableCount: parseInt(room.available_count, 10),
              baseGuests: known?.baseGuests ?? 2,
              maxGuests: known?.maxGuests ?? 2
            };
          });

          this.availableRoomTypes.set(mappedRooms);
          this.isSearching.set(false);

          if (mappedRooms.length === 0) {
            this.searchError.set('No hay habitaciones disponibles en esas fechas. Prueba con otras.');
          } else {
            this.bookingStep.set(2);
          }
        } else {
          this.isSearching.set(false);
          this.searchError.set(SEARCH_FAILED);
          console.error('Unexpected response from the availability endpoint:', res);
        }
      },
      error: (err) => {
        console.error('Error buscando disponibilidad:', err);
        this.isSearching.set(false);
        this.searchError.set(SEARCH_FAILED);
      }
    });
  }

  selectRoom(roomType: any) {
    this.selectedRoomType.set(roomType);
    this.guest.guests = Math.min(this.travelers(), roomType.maxGuests);
    this.clearFormResult();
    this.bookingStep.set(3);
  }

  goBack(step: 1 | 2) {
    this.bookingStep.set(step);
    if (step === 1) this.availableRoomTypes.set([]);
  }

  private clearFormResult() {
    this.formStatus.set('idle');
    this.formMessage.set('');
    this.bookingId.set(null);
  }

  submitForm() {
    // The booking is already stored: sending it again would create a second one.
    if (this.isSubmitting() || this.bookingId()) return;
    this.isSubmitting.set(true);
    this.clearFormResult();

    const payload = {
      name: this.guest.name,
      phone: this.guest.phone,
      email: this.guest.email,
      checkin: this.dates.checkin,
      checkout: this.dates.checkout,
      room_type: this.selectedRoomType()?.id,
      guests: Number(this.guest.guests),
      total_price_per_night: this.currentTotalPerNight,
      origen: "Web Frontend Angular (Public)"
    };

    this.http.post(`${this.apiUrl_public}/lead`, payload).subscribe({
      next: (res: any) => {
        this.isSubmitting.set(false);
        // A failed n8n execution answers HTTP 200 with an empty body: only an explicit success counts.
        if (res?.status === 'success' && res?.booking_id) {
          this.bookingId.set(res.booking_id);
          this.formStatus.set('success');
        } else {
          this.formStatus.set('error');
          console.error('Unexpected response from the booking endpoint:', res);
        }
      },
      error: (err) => {
        this.isSubmitting.set(false);
        if (err.status === 400) {
          this.formMessage.set(err.error?.message || 'Revisa tus datos e intenta de nuevo.');
          this.formStatus.set('invalid');
        }
        else if (err.status === 409) this.formStatus.set('sold_out');
        else if (err.status === 422 && err.error?.booking_id) {
          // The booking was stored; only the e-mail failed.
          this.bookingId.set(err.error.booking_id);
          this.formStatus.set('email_not_sent');
        }
        else {
          this.formStatus.set('error');
          console.error('Error de conexión con n8n:', err);
        }
      }
    });
  }

  resetWizard() {
    this.bookingStep.set(1);
    this.selectedRoomType.set(null);
    this.clearFormResult();
    this.dates = { checkin: '', checkout: '' };
    this.guest = { name: '', email: '', phone: '', guests: 2 };
  }
}
