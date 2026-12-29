/** localStorage key of the latest device time this app has seen (epoch ms only, no user data). */
export const LAST_SEEN_KEY = 'agroerp-last-seen';
/** Small backwards corrections of the clock are normal and tolerated. */
export const CLOCK_TOLERANCE_MS = 5 * 60_000;

function readLastSeen(): number | null {
  try {
    const value = Number(localStorage.getItem(LAST_SEEN_KEY));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function write(value: number): void {
  try {
    localStorage.setItem(LAST_SEEN_KEY, String(value));
  } catch {
    // Storage unavailable: there is no session or offline copy to protect either.
  }
}

/**
 * True when the device clock is behind the latest time already seen: setting it back would stretch the offline window
 * (#1087, phase 3). It stops casual use only; whoever can edit localStorage can remove the mark.
 */
export function isClockRolledBack(now = Date.now()): boolean {
  const seen = readLastSeen();
  return seen !== null && now < seen - CLOCK_TOLERANCE_MS;
}

/** Moves the mark forward, never back. */
export function noteClock(now = Date.now()): void {
  if (now > (readLastSeen() ?? 0)) write(now);
}

/** An online login proves who is there: the current clock becomes the reference, even if it was corrected backwards. */
export function resetClock(now = Date.now()): void {
  write(now);
}
