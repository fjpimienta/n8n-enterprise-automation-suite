import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import { isValidIso15 } from './rfid-frame';

/**
 * Reactive-forms validator for an electronic ear-tag number: empty is valid (combine with
 * `Validators.required` when needed), anything else must be exactly 15 digits.
 */
export const rfidIso15Validator: ValidatorFn = (
  control: AbstractControl,
): ValidationErrors | null => {
  const value = control.value;
  if (value === null || value === undefined || value === '') return null;
  return isValidIso15(value) ? null : { rfidIso15: true };
};
