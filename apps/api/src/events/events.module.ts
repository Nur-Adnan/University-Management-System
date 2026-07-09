import { Global, Module } from '@nestjs/common';
import { DomainEventBus } from './domain-event-bus';

/**
 * Global in-process domain-event bus. Any module can inject `DomainEventBus` to emit domain events
 * or subscribe to them without importing the producing/consuming module (CLAUDE.md §1). Global so a
 * producer needn't import this module explicitly.
 */
@Global()
@Module({
  providers: [DomainEventBus],
  exports: [DomainEventBus],
})
export class EventsModule {}
