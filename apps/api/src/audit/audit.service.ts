import { Injectable, Logger } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { AuditLog, type AuditLogDocument } from './schemas/audit-log.schema';

export interface AuditEntry {
  actorId: string;
  actorEmail?: string;
  action: string;
  resource: string;
  metadata?: Record<string, unknown>;
  ip?: string;
  method?: string;
  path?: string;
  statusCode?: number;
}

const SENSITIVE_KEYS = new Set([
  'password',
  'token',
  'authorization',
  'secret',
  'jwt',
  'accesstoken',
  'refreshtoken',
  'sessiontoken',
  'session',
  'cookie',
  'set-cookie',
  'bearer',
  'apikey',
  'api_key',
  'credentials',
  // Sensitive PII (field-level protection per CLAUDE.md §8) — never persisted to the audit log.
  'nationalid',
  'national_id',
]);

@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(@InjectModel(AuditLog.name) private readonly model: Model<AuditLogDocument>) {}

  /**
   * Append an immutable audit record. A failed audit write is logged loudly (not swallowed
   * silently) but does not break the audited request — availability over a single lost record.
   */
  async record(entry: AuditEntry): Promise<void> {
    try {
      await this.model.create({ ...entry, metadata: redact(entry.metadata) });
    } catch (err) {
      this.logger.error(`Failed to write audit log for action "${entry.action}"`, err as Error);
    }
  }
}

/** Recursively redact known-sensitive keys (nested objects + arrays) before persisting metadata. */
export function redact(metadata?: Record<string, unknown>): Record<string, unknown> | undefined {
  if (!metadata) return undefined;
  return redactValue(metadata) as Record<string, unknown>;
}

function redactValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactValue);
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE_KEYS.has(key.toLowerCase()) ? '[redacted]' : redactValue(val);
    }
    return out;
  }
  return value;
}
