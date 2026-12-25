/** Answers of sp_register_birth_panel (migration 128). Only `recorded` and `duplicate_skipped` mean the birth is stored. */
export const PANEL_BIRTH_STATUSES = [
  'recorded', 'duplicate_skipped', 'possible_duplicate', 'invalid', 'not_found', 'ambiguous', 'forbidden', 'disabled'
] as const;
export type PanelBirthStatus = typeof PANEL_BIRTH_STATUSES[number];

export interface PanelBirthInput {
  damId: string;
  calfSex: string;
  birthDate: string;
  birthWeightKg?: string | number | null;
  notes?: string | null;
  /** Set only after the user confirms that a birth close to another one of the same dam is a twin or a different birth. */
  force?: boolean;
}

export interface PanelBirthResponse {
  status: PanelBirthStatus;
  message?: string;
  code?: string;
  calf_id?: string;
}
