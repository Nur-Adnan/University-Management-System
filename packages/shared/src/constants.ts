/** Canonical role set (seeded; roles are data, not a hardcoded enum forever — see CLAUDE.md RBAC). */
export const ROLES = [
  'SuperAdmin',
  'Admin',
  'Registrar',
  'FinanceOfficer',
  'HR',
  'DepartmentHead',
  'Faculty',
  'Advisor',
  'Librarian',
  'HostelWarden',
  'TransportOfficer',
  'Student',
  'Parent',
  'Applicant',
  'Alumni',
  'Security',
] as const;

export type Role = (typeof ROLES)[number];

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;
