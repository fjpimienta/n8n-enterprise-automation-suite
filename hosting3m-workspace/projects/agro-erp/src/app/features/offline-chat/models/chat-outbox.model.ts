/**
 * - `pending`: certainly not processed by the server. Safe to send.
 * - `sending`: a request is in flight. After `CHAT_SENDING_STALE_MS` it is read as `unconfirmed` (the app was closed).
 * - `unconfirmed`: the server may have processed it. Never resent without an explicit user decision.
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
  /** The user added the event date to a message of an earlier day. */
  dateAdded: boolean;
  status: ChatOutboxStatus;
  sendingAt: string | null;
  schemaVersion: number;
}

export const CHAT_OUTBOX_SCHEMA_VERSION = 1;
export const CHAT_OUTBOX_MAX_ITEMS = 50;
export const CHAT_OUTBOX_MAX_TEXT = 4000;
export const CHAT_SENDING_STALE_MS = 5 * 60_000;
