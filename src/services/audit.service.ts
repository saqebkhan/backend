/**
 * Audit Service
 *
 * Non-blocking, fire-and-forget audit logging.
 * All calls are intentionally NOT awaited — they must never block request handlers.
 *
 * Diff storage strategy:
 * - Values < 500 chars: store full string in previewBefore/previewAfter
 * - Values >= 500 chars: store first 200 chars + '...' + SHA-256 hash
 *
 * Future: Add batching support for bulk operations (AI translate, imports).
 */

import crypto from 'crypto';
import AuditLog from '../models/AuditLog.js';
import { AUDIT_CATEGORIES, AUDIT_SEVERITY, AUDIT_TYPES } from '../constants/index.js';
import { logger } from '../utils/logger.js';

const FULL_STORE_THRESHOLD = 500;
const PREVIEW_MAX_LEN = 200;

function hashValue(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex').slice(0, 16);
}

function buildPreview(value: string | undefined): { preview: string | undefined; hash: string | undefined } {
  if (!value) return { preview: undefined, hash: undefined };
  if (value.length < FULL_STORE_THRESHOLD) {
    return { preview: value, hash: undefined };
  }
  return {
    preview: value.slice(0, PREVIEW_MAX_LEN) + '...',
    hash: hashValue(value),
  };
}

export interface AuditLogInput {
  type: typeof AUDIT_TYPES[keyof typeof AUDIT_TYPES];
  category: typeof AUDIT_CATEGORIES[keyof typeof AUDIT_CATEGORIES];
  severity?: typeof AUDIT_SEVERITY[keyof typeof AUDIT_SEVERITY];
  userId?: string;
  projectId?: string;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, any>;
  /** Full old value — will be truncated/hashed per strategy */
  oldValue?: string;
  /** Full new value — will be truncated/hashed per strategy */
  newValue?: string;
}

export const audit = {
  /**
   * Fire-and-forget audit log write.
   * Never throws — errors are logged but never propagated to callers.
   */
  log(input: AuditLogInput): void {
    const { oldValue, newValue, metadata = {}, ...rest } = input;

    const before = buildPreview(oldValue);
    const after = buildPreview(newValue);

    const fullMetadata: Record<string, any> = {
      ...metadata,
      ...(before.preview !== undefined ? { previewBefore: before.preview } : {}),
      ...(before.hash !== undefined ? { oldHash: before.hash } : {}),
      ...(after.preview !== undefined ? { previewAfter: after.preview } : {}),
      ...(after.hash !== undefined ? { newHash: after.hash } : {}),
    };

    AuditLog.create({
      ...rest,
      severity: rest.severity ?? AUDIT_SEVERITY.INFO,
      metadata: fullMetadata,
    }).catch((err: Error) => {
      logger.error('AuditLog write failed (non-critical):', err.message);
    });
  },

  /**
   * Batch audit log for bulk operations (AI translate, imports).
   * Writes a single summary log entry instead of one per key.
   */
  logBatch(input: Omit<AuditLogInput, 'oldValue' | 'newValue'>): void {
    AuditLog.create({
      ...input,
      severity: input.severity ?? AUDIT_SEVERITY.INFO,
      metadata: input.metadata ?? {},
    }).catch((err: Error) => {
      logger.error('AuditLog batch write failed (non-critical):', err.message);
    });
  },
};
