/**
 * Demo configuration: the closing line of the PDF library, with the fictional hotel. Replaces
 * `projects/ui-pdf-export/src/lib/services/pdf-closing-message.ts` only in the `demo` build (angular.json `fileReplacements`).
 */
import { BRAND } from './brand';

export const PDF_CLOSING_MESSAGE = `Gracias por elegir el ${BRAND.hotelName}, ${BRAND.city}.`;
