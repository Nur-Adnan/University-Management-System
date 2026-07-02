import { describe, it, expect } from 'vitest';
import { subject } from '@casl/ability';
import { buildAbility } from './ability.factory';

describe('buildAbility', () => {
  it('scopes a Student to their OWN student record (positive + negative)', () => {
    const ability = buildAbility(['Student'], { userId: 'me' });
    expect(ability.can('read', subject('Student', { ownerId: 'me' }))).toBe(true);
    expect(ability.can('read', subject('Student', { ownerId: 'someone-else' }))).toBe(false);
  });

  it('lets a Registrar read any student record (privileged, unconditional)', () => {
    const ability = buildAbility(['Registrar'], { userId: 'reg' });
    expect(ability.can('read', subject('Student', { ownerId: 'anyone' }))).toBe(true);
    expect(ability.can('read', 'User')).toBe(true);
  });

  it('denies actions the role has no permission for', () => {
    const student = buildAbility(['Student'], { userId: 'me' });
    expect(student.can('read', 'User')).toBe(false);
    expect(student.can('manage', 'User')).toBe(false);
  });
});
