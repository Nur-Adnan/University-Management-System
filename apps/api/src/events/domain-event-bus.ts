import { Injectable, Logger } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import type { DomainEventMap } from '@ums/shared';

/**
 * A thin in-process domain-event bus over Node's stdlib EventEmitter (CLAUDE.md §1: "domain events
 * — @nestjs/event-emitter or a thin wrapper"). Producers `emit`; consumers `on`. Delivery is
 * synchronous and best-effort: a subscriber's failure is logged and swallowed so it can NEVER
 * propagate back into the publisher — a notification that fails to send must not roll back the grade
 * publish that triggered it. Typed against the shared `DomainEventMap`.
 */
@Injectable()
export class DomainEventBus {
  private readonly logger = new Logger(DomainEventBus.name);
  private readonly emitter = new EventEmitter();

  emit<K extends keyof DomainEventMap>(event: K, payload: DomainEventMap[K]): void {
    this.emitter.emit(event, payload);
  }

  on<K extends keyof DomainEventMap>(
    event: K,
    handler: (payload: DomainEventMap[K]) => void | Promise<void>,
  ): void {
    this.emitter.on(event, (payload: DomainEventMap[K]) => {
      try {
        const result = handler(payload);
        if (result instanceof Promise) result.catch((err) => this.logFailure(event, err));
      } catch (err) {
        this.logFailure(event, err);
      }
    });
  }

  private logFailure(event: string, err: unknown): void {
    this.logger.error(`Subscriber for '${event}' failed: ${(err as Error)?.message ?? err}`);
  }
}
