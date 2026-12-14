// Seeded by 20261214104917_other_parish.sql for consistent reporting.
export const OTHER_PARISH_ID = "247d9931-7c98-49b2-9a27-fab6ee42289f";
export const PARISH_NAME_LIMIT = 120;

export function registrationParishName(parish: { id: string; parish_name: string }, customName?: string) {
  return parish.id === OTHER_PARISH_ID ? customName : parish.parish_name;
}
