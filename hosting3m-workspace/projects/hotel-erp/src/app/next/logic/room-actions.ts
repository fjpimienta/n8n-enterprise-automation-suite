import { can } from './permissions';
import { RoomView } from './room-view';

export type RoomAction = 'checkin' | 'checkout' | 'clean';

export const ROOM_ACTION_LABEL: Record<RoomAction, string> = {
  checkin: 'Check-in',
  checkout: 'Check-out',
  clean: 'Marcar limpia'
};

/**
 * The one direct action a room tile or row offers, or null. It only starts the existing flow (check-in form,
 * check-out validation, cleaning write); payment and role rules stay where they already live. Rooms in maintenance
 * offer none, and a dirty room offers cleaning (only to roles that may clean) instead of check-in.
 */
export function quickAction(room: RoomView, role: unknown): RoomAction | null {
  if (room.status === 'maintenance') return null;
  if (room.status === 'occupied') return 'checkout';
  if (room.status !== 'available') return null;
  if (room.cleaning_status === 'dirty') return can(role, 'finishCleaning') ? 'clean' : null;
  return 'checkin';
}
