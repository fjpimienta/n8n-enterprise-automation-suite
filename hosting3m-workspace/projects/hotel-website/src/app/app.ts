import { Component, OnInit, inject, signal, HostListener, PLATFORM_ID } from '@angular/core';
import { CommonModule, isPlatformBrowser } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { AiChatComponent } from 'ui-chat';
import { environment } from '../environments/environment';

const SEARCH_FAILED = 'No pudimos consultar la disponibilidad. Intenta de nuevo o escríbenos por WhatsApp.';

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

  isMenuOpen = signal(false);
  isScrolled = signal(false);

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
    return room.price + (this.extraGuestsCount * 100);
  }

  get nights(): number {
    const ms = Date.parse(`${this.dates.checkout}T00:00:00Z`) - Date.parse(`${this.dates.checkin}T00:00:00Z`);
    return Number.isFinite(ms) && ms > 0 ? Math.round(ms / 86400000) : 0;
  }

  // Same rule as "Upsert Guest & Book" in n8n, which stores the total and writes it in the e-mail.
  get stayTotal(): number {
    return this.nights * this.currentTotalPerNight;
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

  @HostListener('window:scroll', [])
  onWindowScroll() {
    this.isScrolled.set(window.scrollY > 20);
  }

  toggleMenu() {
    this.isMenuOpen.update(val => !val);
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
            const typeKey = room.type.toLowerCase();
            let icon = 'bed', desc = '', name = room.type;
            let baseGuests = 2, maxGuests = 2;

            if (typeKey.includes('sencilla')) {
              icon = 'user'; desc = '1 Cama Matrimonial'; name = 'Sencilla';
              baseGuests = 2; maxGuests = 3;
            } else if (typeKey.includes('king')) {
              icon = 'crown'; desc = '1 Cama King Size'; name = 'King Size';
              baseGuests = 3; maxGuests = 4;
            } else if (typeKey.includes('doble')) {
              icon = 'users'; desc = '2 Camas Matrimoniales'; name = 'Doble';
              baseGuests = 4; maxGuests = 6;
            } else if (typeKey.includes('triple')) {
              icon = 'bed-double'; desc = 'Máxima Capacidad'; name = 'Triple';
              baseGuests = 6; maxGuests = 8;
            }

            return {
              id: room.type,
              name: name,
              desc: desc,
              price: parseFloat(room.price),
              icon: icon,
              availableCount: parseInt(room.available_count, 10),
              baseGuests: baseGuests,
              maxGuests: maxGuests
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
    this.guest.guests = roomType.baseGuests;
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