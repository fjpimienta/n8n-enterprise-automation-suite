/**
 * Demo configuration: a fictional product and hotel. Replaces `brand.ts` only in the `demo` build (angular.json `fileReplacements`).
 * Every name, city and address here is invented.
 */
import type { Brand } from './brand.model';

export const BRAND: Brand = {
  productName: 'Hotel ERP',
  hotelName: 'Hotel Aurora',
  city: 'Ciudad Demo',
  address: 'Calle Ejemplo 100, Centro, Ciudad Demo',
  logoPath: 'assets/images/logo-hotel-erp.svg',
  logoAlt: 'Logo Hotel ERP',
  chatTitle: 'Asistente Hotel ERP',
  chatLogoPath: 'assets/images/logo-hotel-erp.svg',
  chatColor: '#206bc4',
  themeColor: '#206bc4'
};
