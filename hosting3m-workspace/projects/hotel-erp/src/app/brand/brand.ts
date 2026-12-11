/**
 * Visible identity of the application: hotel name, city, address, logo and chat branding.
 *
 * The production configuration compiles THIS file. The `demo` configuration replaces it with `brand.demo.ts` at build time
 * (angular.json `fileReplacements`), so nothing of the production identity is reachable from the demo module graph.
 * Both files export the same `BRAND` with the shape of `brand.model.ts`. Every component that shows the hotel identity reads `BRAND`.
 */
import type { Brand } from './brand.model';

export const BRAND: Brand = {
  productName: 'AdminHotel',
  hotelName: 'Hotel San José',
  city: 'Catazajá, Chiapas, México',
  address: 'Av. Juarez s/n, Centro, Catazajá, Chiapas',
  logoPath: 'assets/images/logo_hotel_san_jose.png',
  logoAlt: 'Logo Hotel San Jose',
  chatTitle: 'Asistente Hotel San José',
  chatLogoPath: 'assets/images/logo_hotel_san_jose.png',
  chatColor: '#6c9a40',
  themeColor: '#206bc4'
};
