/** Pure rules of the guest directory: stay history, search, views, grouping, duplicates and merging. No Angular, no HTTP. */
import { Guest } from '@core/models/hotel.types';
import { HOURLY_GUEST_NAME } from '@features/booking/logic/stay-capture';
import { bookingDay, todayInMexico } from '@features/finance/logic/cash-ledger';
import { balanceOf } from '../../../next/logic/balance-due';

export const fold = (v: unknown): string =>
  String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
const digits = (v: unknown): string => String(v ?? '').replace(/\D/g, '');
const clean = (v: unknown): string => String(v ?? '').trim().replace(/\s+/g, ' ');

/** The database needs an e-mail and a document per guest; the app fills them with these placeholders, which are never shown. */
export const realEmail = (v: unknown): string => (clean(v).toLowerCase().startsWith('no-email-') ? '' : clean(v));
export const realDoc = (v: unknown): string => (clean(v).startsWith('INT-') ? '' : clean(v));

const MERGED = /\[Unificado con #\d+/;
/** The record was merged into another one (the note is written before its bookings are moved). */
export const hasMergeNote = (g: Pick<Guest, 'notes'> | null | undefined): boolean => MERGED.test(String(g?.notes ?? ''));
/** Hourly rentals are captured without a name: they are not people that can be told apart. */
export const isGenericGuest = (g: Pick<Guest, 'full_name'> | null | undefined): boolean => fold(g?.full_name) === fold(HOURLY_GUEST_NAME);

export interface GuestCard {
  guest: Guest;
  id: number;
  name: string;
  phone: string;
  email: string;
  doc: string;
  generic: boolean;
  /** Every booking of the guest, newest first (cancelled ones included). */
  bookings: any[];
  stays: number;
  nights: number;
  paid: number;
  /** Owed for stays that already happened or are in progress; quotes and future reservations are not a debt. */
  balance: number;
  /** Day of the last arrival, '' without stays. */
  lastDay: string;
  /** The stay in progress and the next reservation, if any. */
  current: any | null;
  next: any | null;
}

const status = (b: any): string => String(b?.status ?? '').toLowerCase().trim();
const money = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

export function nightsBetween(from: string, to: string): number {
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
  return days > 0 ? days : 0;
}

/** One card per guest, with the figures of their bookings. Records already merged into another one are left out. */
export function buildDirectory(guests: readonly Guest[], bookings: readonly any[], today: string = todayInMexico()): GuestCard[] {
  const byGuest = new Map<number, any[]>();
  for (const b of bookings) {
    const id = Number(b?.guest_id);
    if (!(id > 0)) continue;
    const list = byGuest.get(id);
    if (list) list.push(b); else byGuest.set(id, [b]);
  }
  const cards: GuestCard[] = [];
  for (const guest of guests) {
    const id = Number(guest.id);
    const own = byGuest.get(id) ?? [];
    if (hasMergeNote(guest) && !own.length) continue;
    const dated = own.map(b => ({ b, day: bookingDay(b.check_in) })).sort((a, z) => z.day.localeCompare(a.day));
    const stays = dated.filter(({ b }) => ['checked_in', 'checked_out'].includes(status(b)));
    const upcoming = dated.filter(({ b, day }) => ['pending', 'confirmed'].includes(status(b)) && day >= today);
    cards.push({
      guest, id,
      name: clean(guest.full_name) || 'Sin nombre',
      phone: clean(guest.phone), email: realEmail(guest.email), doc: realDoc(guest.doc_id),
      generic: isGenericGuest(guest),
      bookings: dated.map(({ b }) => b),
      stays: stays.length,
      nights: stays.reduce((n, { b, day }) => n + nightsBetween(day, bookingDay(b.check_out)), 0),
      paid: own.reduce((n, b) => n + (status(b) === 'cancelled' ? 0 : money(b.amount_paid)), 0),
      balance: stays.reduce((n, { b }) => n + balanceOf(b), 0),
      lastDay: stays[0]?.day ?? '',
      current: stays.find(({ b }) => status(b) === 'checked_in')?.b ?? null,
      next: upcoming.at(-1)?.b ?? null
    });
  }
  return cards;
}

export type GuestView = 'all' | 'in_house' | 'upcoming' | 'frequent' | 'vip' | 'balance' | 'invoice' | 'no_contact' | 'hourly';
export const GUEST_VIEWS: readonly { value: GuestView; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'in_house', label: 'Hospedados' },
  { value: 'upcoming', label: 'Por llegar' },
  { value: 'frequent', label: 'Frecuentes' },
  { value: 'vip', label: 'VIP' },
  { value: 'balance', label: 'Con saldo' },
  { value: 'invoice', label: 'Piden factura' },
  { value: 'no_contact', label: 'Sin contacto' },
  { value: 'hourly', label: 'Descanso (sin nombre)' }
];
export const FREQUENT_STAYS = 3;

export function inView(c: GuestCard, view: GuestView): boolean {
  if (view === 'hourly') return c.generic;
  if (c.generic) return false;
  switch (view) {
    case 'in_house': return !!c.current;
    case 'upcoming': return !!c.next;
    case 'frequent': return c.stays >= FREQUENT_STAYS;
    case 'vip': return c.guest.vip_status === true;
    case 'balance': return c.balance > 0;
    case 'invoice': return c.guest.requires_invoice === true;
    case 'no_contact': return !c.phone && !c.email;
    default: return true;
  }
}

/** Every word must appear in the name, city, state, e-mail or document; a number of 4 digits or more also matches the phone. */
export function matchesGuest(c: GuestCard, text: string): boolean {
  const wanted = fold(text);
  if (!wanted) return true;
  if (/^[\d\s()+-]+$/.test(wanted) && digits(wanted).length >= 4 && digits(c.phone).includes(digits(wanted))) return true;
  const haystack = [c.name, c.guest.city, c.guest.state, c.email, c.doc].map(fold).join(' ');
  return wanted.split(' ').every(word => haystack.includes(word));
}

export type GuestSort = 'recent' | 'name' | 'stays' | 'newest';
export const GUEST_SORTS: readonly { value: GuestSort; label: string }[] = [
  { value: 'recent', label: 'Última visita' },
  { value: 'name', label: 'Nombre (A-Z)' },
  { value: 'stays', label: 'Más estancias' },
  { value: 'newest', label: 'Registro más reciente' }
];
const byName = (a: GuestCard, b: GuestCard) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }) || a.id - b.id;

export function sortGuests(cards: readonly GuestCard[], sort: GuestSort): GuestCard[] {
  const by: Record<GuestSort, (a: GuestCard, b: GuestCard) => number> = {
    name: byName,
    recent: (a, b) => b.lastDay.localeCompare(a.lastDay) || byName(a, b),
    stays: (a, b) => b.stays - a.stays || byName(a, b),
    newest: (a, b) => b.id - a.id
  };
  return [...cards].sort(by[sort]);
}

export type GuestGrouping = 'none' | 'initial' | 'visit' | 'city';
export const GUEST_GROUPINGS: readonly { value: GuestGrouping; label: string }[] = [
  { value: 'none', label: 'Sin agrupar' },
  { value: 'visit', label: 'Por última visita' },
  { value: 'initial', label: 'Por inicial' },
  { value: 'city', label: 'Por ciudad' }
];
export interface GuestGroup { key: string; label: string; cards: GuestCard[] }

const daysAgo = (day: string, today: string): number => nightsBetween(day, today);

function groupOf(c: GuestCard, by: GuestGrouping, today: string): { key: string; label: string } {
  if (by === 'initial') {
    const letter = fold(c.name).charAt(0).toUpperCase();
    return /[A-Z]/.test(letter) ? { key: letter, label: letter } : { key: '~', label: 'Otros' };
  }
  if (by === 'city') {
    const city = clean(c.guest.city);
    return city ? { key: fold(city), label: city } : { key: '~', label: 'Sin ciudad' };
  }
  if (by === 'visit') {
    if (c.current) return { key: '0', label: 'Hospedados ahora' };
    if (!c.lastDay) return { key: '9', label: 'Sin estancias' };
    const days = daysAgo(c.lastDay, today);
    if (days <= 30) return { key: '1', label: 'Últimos 30 días' };
    if (days <= 90) return { key: '2', label: 'De 1 a 3 meses' };
    if (days <= 365) return { key: '3', label: 'De 3 meses a 1 año' };
    return { key: '4', label: 'Hace más de 1 año' };
  }
  return { key: '', label: '' };
}

/** Groups in a fixed order ("Otros" and "Sin ..." last); inside each one the cards keep the order they came in. */
export function groupGuests(cards: readonly GuestCard[], by: GuestGrouping, today: string = todayInMexico()): GuestGroup[] {
  const groups = new Map<string, GuestGroup>();
  for (const c of cards) {
    const { key, label } = groupOf(c, by, today);
    const group = groups.get(key);
    if (group) group.cards.push(c); else groups.set(key, { key, label, cards: [c] });
  }
  return [...groups.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** Registered people that look like the one being typed, by name (3 letters or more) or by phone (7 digits or more). */
export function suggestGuests(cards: readonly GuestCard[], name: string, phone = '', limit = 5): GuestCard[] {
  const wanted = fold(name);
  const phoneDigits = digits(phone).slice(-10);
  const byText = wanted.length >= 3 && wanted !== fold(HOURLY_GUEST_NAME);
  const byPhone = phoneDigits.length >= 7;
  if (!byText && !byPhone) return [];
  const hits = cards.filter(c => !c.generic && !hasMergeNote(c.guest) && (
    (byPhone && digits(c.phone).includes(phoneDigits)) ||
    (byText && wanted.split(' ').every(word => fold(c.name).split(' ').some(part => part.startsWith(word))))
  ));
  return sortGuests(hits, 'recent').slice(0, limit);
}

const usablePhone = (v: string): string => {
  const d = digits(v).slice(-10);
  return d.length === 10 && !/^(\d)\1+$/.test(d) ? d : '';
};

/** One letter missing, extra or changed, in words long enough for it to look like a typing mistake. */
function almostEqual(a: string, b: string): boolean {
  if (a === b || Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  // Mario/María or Daniel/Daniela are different people, not typing mistakes.
  const gender = (x: string, y: string) => x === `${y}a` || (x.slice(0, -1) === y.slice(0, -1) && x.endsWith('a') && y.endsWith('o'));
  if (gender(a, b) || gender(b, a)) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1);
}

/** Pairs of full names that differ by one letter in one word ("Aguilar" / "Aguilae"). */
export function almostEqualNames(names: readonly string[]): [string, string][] {
  const buckets = new Map<string, { name: string; word: string }[]>();
  const pairs: [string, string][] = [];
  for (const name of new Set(names)) {
    const words = name.split(' ');
    if (words.length < 2) continue;
    words.forEach((word, at) => {
      const key = `${at}:${words.map((w, i) => (i === at ? '*' : w)).join(' ')}`;
      const bucket = buckets.get(key) ?? [];
      for (const other of bucket) if (almostEqual(other.word, word)) pairs.push([other.name, name]);
      bucket.push({ name, word });
      buckets.set(key, bucket);
    });
  }
  return pairs;
}

export interface DuplicateGroup { key: string; reason: string; cards: GuestCard[] }

/**
 * Records that may be the same person: same or almost the same full name (two words or more), phone, e-mail or document. It is only a
 * suggestion: homonyms and relatives who share a phone exist, so a person always decides. The record with more stays
 * (then the oldest) comes first, as the one to keep.
 */
export function findDuplicates(cards: readonly GuestCard[]): DuplicateGroup[] {
  const people = cards.filter(c => !c.generic);
  const parent = people.map((_, i) => i);
  const find = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const firstByKey = new Map<string, number>();
  const shared: { i: number; reason: string }[] = [];
  people.forEach((c, i) => {
    const name = fold(c.name);
    const keys: [string, string][] = [
      ['nombre', name.includes(' ') && c.name !== 'Sin nombre' ? name : ''], ['teléfono', usablePhone(c.phone)],
      ['correo', fold(c.email)], ['documento', fold(c.doc)]
    ];
    for (const [reason, value] of keys) {
      if (!value) continue;
      const first = firstByKey.get(`${reason}:${value}`);
      if (first === undefined) { firstByKey.set(`${reason}:${value}`, i); continue; }
      parent[find(i)] = find(first);
      shared.push({ i, reason });
    }
  });
  const near = new Set<number>();
  for (const [a, b] of almostEqualNames(people.filter(c => c.name !== 'Sin nombre').map(c => fold(c.name)))) {
    const i = firstByKey.get(`nombre:${a}`)!, j = firstByKey.get(`nombre:${b}`)!;
    parent[find(j)] = find(i);
    near.add(i);
  }
  const nearRoots = new Set([...near].map(find));
  const groups = new Map<number, GuestCard[]>();
  people.forEach((c, i) => { const root = find(i); groups.set(root, [...(groups.get(root) ?? []), c]); });
  const reasons = new Map<number, Set<string>>();
  for (const { i, reason } of shared) { const root = find(i); reasons.set(root, (reasons.get(root) ?? new Set()).add(reason)); }
  return [...groups.entries()].filter(([, list]) => list.length > 1).map(([root, list]) => {
    const sorted = [...list].sort((a, b) => Number(hasMergeNote(a.guest)) - Number(hasMergeNote(b.guest)) || b.stays - a.stays || a.id - b.id);
    return { key: sorted.map(c => c.id).join('-'), reason: reasonOf([...(reasons.get(root) ?? [])], nearRoots.has(root)), cards: sorted };
  }).sort((a, b) => byName(a.cards[0], b.cards[0]));
}

const reasonOf = (same: string[], near: boolean): string =>
  [same.length ? `Mismo ${same.join(' y ')}` : '', near ? 'Nombre casi igual' : ''].filter(Boolean).join(' · ');

/**
 * Records of a group that are safe to mark beforehand for merging into `keepId`: exactly the same name, and either three words
 * or more (name and two surnames) or a shared phone, e-mail or document. A record whose contact data contradicts the kept one,
 * or another one already marked, is left for a person to decide. So is any name that is only similar.
 */
export function safeToMerge(cards: readonly GuestCard[], keepId: number): Set<number> {
  const keep = cards.find(c => c.id === keepId);
  const safe = new Set<number>();
  if (!keep) return safe;
  const contact = (c: GuestCard) => [usablePhone(c.phone) || digits(c.phone), fold(c.email), fold(c.doc)];
  const known = contact(keep);
  const name = fold(keep.name);
  const fullName = name.split(' ').length >= 3;
  for (const c of cards) {
    if (c.id === keepId || fold(c.name) !== name) continue;
    const own = contact(c);
    if (own.some((v, i) => v && known[i] && v !== known[i])) continue;
    if (!fullName && !own.some((v, i) => v && v === known[i])) continue;
    own.forEach((v, i) => { known[i] ||= v; });
    safe.add(c.id);
  }
  return safe;
}

/** Contact data (and the VIP mark) typed in a form that the registered guest does not have yet. Existing data is never replaced. */
export function missingGuestData(guest: Partial<Guest>, typed: Partial<Record<keyof Guest, unknown>>): Partial<Guest> {
  const patch: Record<string, string | boolean> = {};
  const put = (key: keyof Guest, has: string, value: string) => { if (!has && value) patch[key] = value; };
  put('phone', clean(guest.phone), clean(typed.phone));
  put('email', realEmail(guest.email), realEmail(typed.email));
  put('doc_id', realDoc(guest.doc_id), realDoc(typed.doc_id));
  put('city', clean(guest.city), clean(typed.city));
  put('state', clean(guest.state), clean(typed.state));
  put('country', clean(guest.country), clean(typed.country));
  if (!guest.vip_status && typed.vip_status === true) patch['vip_status'] = true;
  return patch as Partial<Guest>;
}

export interface MergePlan {
  /** Fields the kept record receives (only what it lacks). */
  keep: Partial<Guest>;
  /** Notes of the retired record: which bookings and unique data moved, so the merge can be undone by hand. */
  note: string;
  /** Unique data the kept record takes, which the retired one must release first. */
  releases: ('email' | 'doc_id')[];
}

export function planMerge(keep: Guest, duplicate: Guest, bookingIds: readonly number[], today: string = todayInMexico()): MergePlan {
  const patch: Partial<Guest> = missingGuestData(keep, duplicate as any);
  if (!keep.requires_invoice && duplicate.requires_invoice) patch.requires_invoice = true;
  const own = clean(keep.notes), other = clean(duplicate.notes);
  if (other && !hasMergeNote(duplicate) && !fold(own).includes(fold(other))) {
    patch.notes = own ? `${String(keep.notes).trim()}\n${String(duplicate.notes).trim()}` : String(duplicate.notes).trim();
  }
  const releases = (['email', 'doc_id'] as const).filter(k => k in patch);
  const parts = [`[Unificado con #${keep.id} el ${today}]`, `Reservas movidas: ${bookingIds.length ? bookingIds.join(', ') : 'ninguna'}.`];
  if (patch.email) parts.push(`Correo: ${patch.email}.`);
  if (patch.doc_id) parts.push(`Documento: ${patch.doc_id}.`);
  return { keep: patch, releases: [...releases], note: [String(duplicate.notes ?? '').trim(), parts.join(' ')].filter(Boolean).join('\n') };
}
