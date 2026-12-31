import type { ExpenseInput } from '@core/models/agri-expense.model';
import type { CensusReason } from '@core/models/agri.model';

export const CAPTURE_SCHEMA_VERSION = 1;
/** A lot can have hundreds of rows, and each count is one record. */
export const CAPTURE_MAX_ITEMS = 300;
/** A `sending` record older than this was interrupted (the app was closed): it is shown as unconfirmed. */
export const CAPTURE_SENDING_STALE_MS = 2 * 60 * 1000;

/** `unconfirmed` = it left the device and no answer arrived. The server runs each id once, so sending it again is safe. */
export type CaptureStatus = 'pending' | 'sending' | 'unconfirmed';
/** What the user may accept after the server asks (see migrations 130 and 131). */
export type CaptureQuestion = 'OLD_DATE' | 'POSSIBLE_DUPLICATE' | 'COUNT_CHANGED' | 'ANIMAL_LEFT';

/** What the user typed, kept to edit the record before sending it. */
export interface CensusCaptureInput {
  rowId: string;
  alive: string;
  reason: CensusReason;
  censusDate: string;
  notes: string;
  /** Plants and positions the device showed when counting. */
  baseAlive: number;
  basePositions: number;
  /** Only when an administrator changed them (online). */
  positions: number | null;
}

export type LivestockCaptureKind = 'LIVESTOCK_WEIGHT' | 'LIVESTOCK_HEALTH' | 'LIVESTOCK_EXPENSE' | 'LIVESTOCK_BIRTH';

/** What the user typed in a livestock form. Each kind uses only its own fields; the rest stay empty. */
export interface LivestockCaptureInput {
  /** Empty only in a general expense. In a birth it is the dam. */
  livestockId: string;
  eventDate: string;
  /** Weigh-in, or weight at birth (optional). */
  weightKg: string;
  /** Notes of a health event or a birth, or description of an expense. */
  description: string;
  eventType: string;
  result: string;
  gestationDays: string;
  uterus: string;
  ovary: string;
  calfSex: string;
  category: string;
  amount: string;
  quantity: string;
  unitMeasure: string;
  healthEventId: string;
}

/** One record as the screens hand it over. `payload` is frozen: the same id always travels with the same data. */
export type CaptureDraft = (
  | { kind: 'PALM_CENSUS'; input: CensusCaptureInput }
  | { kind: 'PALM_EXPENSE'; input: ExpenseInput }
  | { kind: LivestockCaptureKind; input: LivestockCaptureInput }
) & { payload: Record<string, unknown>; title: string };

/** Last answer of the server for a record that is still on the device. */
export interface CaptureNotice {
  message: string;
  /** Present when the user can accept and send it as it is. */
  question?: CaptureQuestion;
}

export type CaptureItem = CaptureDraft & {
  id: string;
  user: string;
  id_company: number;
  capturedAt: string;
  status: CaptureStatus;
  sendingAt: string | null;
  accepted: CaptureQuestion[];
  notice: CaptureNotice | null;
  schemaVersion: number;
};

export type CaptureOutcome =
  | { kind: 'recorded'; changed: boolean | null }
  /** On the device: `offline` no connection, `session` the session expired, `question` / `rejected` / `failed` the server did not record it. */
  | { kind: 'saved'; reason: 'offline' | 'session' | 'unconfirmed' | 'question' | 'rejected' | 'failed'; message: string }
  /** Neither recorded nor saved: the form keeps what was typed. */
  | { kind: 'refused'; message: string };
