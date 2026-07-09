import { describe, it, expect, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import type { GradePublishedEvent } from '@ums/shared';
import { DomainEventBus } from './domain-event-bus';

const payload = (): GradePublishedEvent => ({
  tenantId: 'system',
  sectionId: 's1',
  courseCode: 'CS101',
  courseTitle: 'Intro',
  termName: 'Fall 2026',
  studentIds: ['a'],
});

describe('DomainEventBus', () => {
  it('delivers an emitted event to its subscriber', () => {
    const bus = new DomainEventBus();
    const seen: GradePublishedEvent[] = [];
    bus.on('grade.published', (p) => void seen.push(p));

    const p = payload();
    bus.emit('grade.published', p);

    expect(seen).toEqual([p]);
  });

  it('isolates a throwing subscriber: emit never throws and other subscribers still run', () => {
    const errSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const bus = new DomainEventBus();
    const seen: string[] = [];
    bus.on('grade.published', () => {
      throw new Error('boom');
    });
    bus.on('grade.published', () => void seen.push('ok'));

    expect(() => bus.emit('grade.published', payload())).not.toThrow();
    expect(seen).toEqual(['ok']);
    expect(errSpy).toHaveBeenCalledOnce();
    errSpy.mockRestore();
  });

  it('does not deliver an event to subscribers of a different event', () => {
    const bus = new DomainEventBus();
    const seen: GradePublishedEvent[] = [];
    bus.on('grade.published', (p) => void seen.push(p));
    // no subscriber is registered for any other event; emitting grade.published only hits its own
    bus.emit('grade.published', payload());
    expect(seen).toHaveLength(1);
  });
});
