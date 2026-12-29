/**
 * - `pending`: certainly not processed by the server. Safe to send.
 * - `sending`: a request is in flight. After `CHAT_SENDING_STALE_MS` it is read as `unconfirmed` (the app was closed).
 * - `unconfirmed`: the server may have processed it. See `safeRetry`.
 */
export type ChatOutboxStatus = 'pending' | 'sending' | 'unconfirmed';

export interface ChatOutboxItem {
  id: string;
  user: string;
  id_company: number;
  text: string;
  /** ISO-8601 UTC time at which the user wrote the message. */
  capturedAt: string;
  /** Calendar day of `capturedAt` in America/Mexico_City. */
  capturedDay: string;
  status: ChatOutboxStatus;
  sendingAt: string | null;
  /**
   * The server knows this `id` (migration 129): sending it again with the same id never records it twice.
   * False or missing (saved before phase 2, or the server gave the first run up as lost): only as a new message, after the user confirms.
   */
  safeRetry?: boolean;
  schemaVersion: number;
}

export const CHAT_OUTBOX_SCHEMA_VERSION = 1;
export const CHAT_OUTBOX_MAX_ITEMS = 50;
export const CHAT_OUTBOX_MAX_TEXT = 4000;
export const CHAT_SENDING_STALE_MS = 5 * 60_000;
