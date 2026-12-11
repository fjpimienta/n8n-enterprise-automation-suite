/** Shape shared by `brand.ts` (production) and `brand.demo.ts` (demo build). Kept apart so the build-time file replacement never replaces it. */
export interface Brand {
  /** Product name (page title, install name). */
  readonly productName: string;
  /** Name of the hotel shown in menus, headers, login and documents. */
  readonly hotelName: string;
  /** City line of the login page. */
  readonly city: string;
  /** Address line printed on generated documents. */
  readonly address: string;
  /** Logo image, relative to the site root. */
  readonly logoPath: string;
  readonly logoAlt: string;
  /** Chat widget title, logo and primary color. */
  readonly chatTitle: string;
  readonly chatLogoPath: string;
  readonly chatColor: string;
  /** Browser theme color. */
  readonly themeColor: string;
}

/** Payment instructions printed on the reservation PDF (`payment-footer.ts` in production, `payment-footer.demo.ts` in the demo build). */
export interface PaymentFooter {
  readonly title: string;
  readonly lines: readonly string[];
}
