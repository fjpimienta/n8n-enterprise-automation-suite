/** Conversation id kept in this browser tab, tied to the user and company that started it. No message is stored. */
export interface ChatSessionOwner { user: string; id_company: number; }

const KEY = 'ui-chat.session';
const ID = /^web-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function newSessionId(): string {
  return 'web-' + crypto.randomUUID();
}

/** Null when there is nothing stored, it is malformed, or it belongs to another user or company. */
export function readSessionId(owner: ChatSessionOwner | null): string | null {
  if (!owner) return null;
  try {
    const stored = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    return stored?.user === owner.user && stored?.id_company === owner.id_company && ID.test(stored?.id) ? stored.id : null;
  } catch {
    return null;
  }
}

/** Without an owner nothing is stored: the conversation lives in memory only. */
export function writeSessionId(owner: ChatSessionOwner | null, id: string): void {
  try {
    if (owner) sessionStorage.setItem(KEY, JSON.stringify({ user: owner.user, id_company: owner.id_company, id }));
    else sessionStorage.removeItem(KEY);
  } catch {
    // Storage blocked or full: the conversation still works, only a reload starts a new one.
  }
}
