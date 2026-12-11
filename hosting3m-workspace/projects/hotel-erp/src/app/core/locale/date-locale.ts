/**
 * Spanish (Mexico) date locale for the `date` pipe.
 *
 * Importing this file registers the locale data once. It does NOT change the application's default locale (there is no global
 * `LOCALE_ID`, by decision): templates that print a month name pass `DATE_LOCALE` explicitly, e.g. `date:'dd MMM':'UTC':'es-MX'`.
 * Stored values and the values sent to the backend are not affected: this only changes how a date is shown.
 */
import { registerLocaleData } from '@angular/common';
import localeEsMx from '@angular/common/locales/es-MX';

export const DATE_LOCALE = 'es-MX';

registerLocaleData(localeEsMx, DATE_LOCALE);
