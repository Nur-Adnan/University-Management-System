import type { Role } from './constants';

/**
 * Fine-grained permission registry. Format: '<resource>.<action>' with a single-word resource (so
 * the CASL ability factory's capitalize-to-subject mapping keeps working). This is the canonical
 * list; roles map to subsets of it. Web can import these for UI gating; the API enforces them.
 */
export const PERMISSIONS = [
  'user.read',
  'user.manage',
  'student.read',
  'student.write',
  'student.manage',
  'course.read',
  'course.register',
  'course.write',
  'course.manage',
  'grade.read',
  'grade.submit',
  'grade.publish',
  'invoice.read',
  'invoice.create',
  'invoice.manage',
  'audit.read',
  'faculty.read',
  'faculty.manage',
  'department.read',
  'department.manage',
  'program.read',
  'program.manage',
  'curriculum.read',
  'curriculum.manage',
  'term.read',
  'term.manage',
  'person.read',
  'person.manage',
  'employee.read',
  'employee.manage',
  'section.read',
  'section.manage',
  'enrollment.read',
  'enrollment.manage',
  'notification.read',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export type UserStatus = 'active' | 'invited' | 'suspended' | 'disabled';

/** Read access across the academic spine — granted broadly (scope is narrowed in services). */
const ACADEMIC_READS: Permission[] = [
  'faculty.read',
  'department.read',
  'program.read',
  'curriculum.read',
  'course.read',
  'term.read',
  'person.read',
  'student.read',
  'employee.read',
  'section.read',
  'enrollment.read',
];

/** Manage access across the academic spine — the registrar/admin write surface. */
const ACADEMIC_MANAGE: Permission[] = [
  'faculty.manage',
  'department.manage',
  'program.manage',
  'curriculum.manage',
  'course.write',
  'course.manage',
  'term.manage',
  'person.manage',
  'student.write',
  'student.manage',
  'employee.manage',
  'section.manage',
  'enrollment.manage',
];

/** Role → permission set (seed). Roles are data; this is the default mapping applied at login. */
export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  SuperAdmin: [...PERMISSIONS],
  Admin: [
    ...ACADEMIC_READS,
    ...ACADEMIC_MANAGE,
    'user.read',
    'user.manage',
    'grade.read',
    'grade.publish',
    'invoice.read',
    'audit.read',
  ],
  Registrar: [
    ...ACADEMIC_READS,
    ...ACADEMIC_MANAGE,
    'user.read',
    'grade.read',
    'grade.publish',
    'audit.read',
  ],
  FinanceOfficer: [
    'invoice.read',
    'invoice.create',
    'invoice.manage',
    'student.read',
    'person.read',
  ],
  HR: ['user.read', 'person.read', 'person.manage', 'employee.read', 'employee.manage'],
  DepartmentHead: [...ACADEMIC_READS, 'section.manage', 'grade.read'],
  Faculty: ['course.read', 'section.read', 'enrollment.read', 'grade.read', 'grade.submit'],
  Advisor: [
    'student.read',
    'course.read',
    'curriculum.read',
    'term.read',
    'enrollment.read',
    'grade.read',
  ],
  Librarian: [],
  HostelWarden: [],
  TransportOfficer: [],
  Student: [
    'student.read',
    'course.read',
    'course.register',
    'curriculum.read',
    'term.read',
    'grade.read',
    'invoice.read',
    'notification.read',
  ],
  Parent: ['student.read', 'invoice.read'],
  Applicant: [],
  Alumni: [],
  Security: [],
};

/** Roles whose scope is institution/campus/department-wide (not limited to their own records). */
export const PRIVILEGED_ROLES: readonly Role[] = [
  'SuperAdmin',
  'Admin',
  'Registrar',
  'DepartmentHead',
  'FinanceOfficer',
  'HR',
];

/** Union of permissions granted by the given roles (deduped). */
export function permissionsForRoles(roles: Role[]): Permission[] {
  const set = new Set<Permission>();
  for (const r of roles) {
    for (const p of ROLE_PERMISSIONS[r] ?? []) set.add(p);
  }
  return [...set];
}
