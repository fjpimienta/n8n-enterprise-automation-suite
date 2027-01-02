import { blankToNull } from '@features/agriculture/utils/agri.util';
import { CaptureDraft, LivestockCaptureInput, LivestockCaptureKind } from '../models/capture.model';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Same limits as sp_offline_capture (131). */
const MIN_WEIGHT_KG = 1;
const MAX_GESTATION_DAYS = 400;

export function livestockInput(values: Partial<LivestockCaptureInput>): LivestockCaptureInput {
  return {
    livestockId: '', eventDate: '', weightKg: '', description: '', eventType: '', result: '', gestationDays: '', uterus: '', ovary: '',
    calfSex: '', category: '', amount: '', quantity: '', unitMeasure: '', healthEventId: '', ...values,
  };
}

/** First error of the record, or null. The server checks everything again. `today` is the Mexico City day. */
export function validateLivestockCapture(kind: LivestockCaptureKind, input: LivestockCaptureInput, today: string): string | null {
  if (!input.livestockId && kind !== 'LIVESTOCK_EXPENSE') return 'Falta el animal.';
  if (!DAY.test(input.eventDate)) return 'Captura la fecha.';
  if (input.eventDate > today) return 'La fecha no puede ser futura.';
  switch (kind) {
    case 'LIVESTOCK_WEIGHT':
      return toNumber(input.weightKg) >= MIN_WEIGHT_KG ? null : 'El peso debe ser de 1 kg o más.';
    case 'LIVESTOCK_HEALTH': {
      const days = input.gestationDays.trim() === '' ? 0 : toNumber(input.gestationDays);
      return input.eventType !== 'PALPACION' || input.result !== 'PREÑADA' || (Number.isInteger(days) && days >= 0 && days <= MAX_GESTATION_DAYS)
        ? null : `Los días de gestación van de 0 a ${MAX_GESTATION_DAYS}.`;
    }
    case 'LIVESTOCK_EXPENSE':
      if (!input.category) return 'Elige una categoría.';
      if (!(toNumber(input.amount) >= 0.01)) return 'Captura un monto mayor a 0.';
      return input.quantity.trim() === '' || toNumber(input.quantity) >= 0 ? null : 'Revisa la cantidad.';
    case 'LIVESTOCK_BIRTH':
      if (!input.calfSex) return 'Elige el sexo de la cría.';
      return input.weightKg.trim() === '' || toNumber(input.weightKg) > 0 ? null : 'Revisa el peso al nacer.';
  }
}

/** Call only after `validateLivestockCapture` returned null. */
export function livestockDraft(kind: LivestockCaptureKind, input: LivestockCaptureInput, title: string): CaptureDraft {
  return { kind, input, title, payload: { livestock_id: input.livestockId || null, event_date: input.eventDate, ...fields(kind, input) } };
}

/** "Arete 123 · Fuego 45": what the user needs to recognize the animal without the inventory. */
export function animalTitle(earTag: string | null | undefined, fireNumber?: string | null): string {
  const tag = (earTag ?? '').trim();
  const fire = (fireNumber ?? '').trim();
  const known = [tag && tag.toUpperCase() !== 'S/N' ? `Arete ${tag}` : '', fire ? `Fuego ${fire}` : ''].filter(Boolean);
  return known.join(' · ') || 'Animal sin arete';
}

function fields(kind: LivestockCaptureKind, input: LivestockCaptureInput): Record<string, unknown> {
  switch (kind) {
    case 'LIVESTOCK_WEIGHT':
      return { weight_kg: toNumber(input.weightKg) };
    case 'LIVESTOCK_HEALTH':
      return {
        event_type: input.eventType, description: input.description.trim(),
        ...(input.eventType === 'PALPACION' ? {
          resultado: input.result, dias_gestacion: input.result === 'PREÑADA' ? toNumber(input.gestationDays) || 0 : 0,
          condicion_utero: input.uterus, ovario_afectado: input.ovary,
        } : {}),
      };
    case 'LIVESTOCK_EXPENSE':
      return {
        category: input.category, amount: toNumber(input.amount), quantity: input.quantity.trim() === '' ? null : toNumber(input.quantity),
        unit_measure: blankToNull(input.unitMeasure), description: blankToNull(input.description), health_event_id: input.healthEventId || null,
      };
    case 'LIVESTOCK_BIRTH':
      return { calf_sex: input.calfSex, birth_weight_kg: input.weightKg.trim() === '' ? null : String(toNumber(input.weightKg)), notes: input.description.trim() };
  }
}

/** NaN when it is empty or not a number, so every comparison above fails. A decimal comma is accepted. */
function toNumber(value: string): number {
  const text = value.trim().replace(',', '.');
  return text === '' ? NaN : Number(text);
}
