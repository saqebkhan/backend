import mongoose, { Schema, Document } from 'mongoose';
import { AUDIT_CATEGORIES, AUDIT_SEVERITY, AUDIT_TYPES } from '../constants/index.js';

export interface IAuditLog extends Document {
  type: string;
  category: string;
  severity: string;
  userId?: mongoose.Types.ObjectId;
  projectId?: mongoose.Types.ObjectId;
  entityType?: string;
  entityId?: mongoose.Types.ObjectId;
  metadata: {
    key?: string;
    language?: string;
    namespace?: string;
    environment?: string;
    previewBefore?: string;
    previewAfter?: string;
    oldHash?: string;
    newHash?: string;
    keysCount?: number;
    targetLanguages?: string[];
    durationMs?: number;
    errorMessage?: string;
    [key: string]: any;
  };
  createdAt: Date;
}

const AuditLogSchema: Schema = new Schema({
  type: {
    type: String,
    required: true,
    enum: Object.values(AUDIT_TYPES),
    index: true,
  },
  category: {
    type: String,
    required: true,
    enum: Object.values(AUDIT_CATEGORIES),
    index: true,
  },
  severity: {
    type: String,
    enum: Object.values(AUDIT_SEVERITY),
    default: AUDIT_SEVERITY.INFO,
  },
  userId: { type: Schema.Types.ObjectId, ref: 'User', index: true },
  projectId: { type: Schema.Types.ObjectId, ref: 'Project', index: true },
  entityType: { type: String },
  entityId: { type: Schema.Types.ObjectId },
  metadata: { type: Schema.Types.Mixed, default: {} },
}, {
  timestamps: { createdAt: true, updatedAt: false },
  versionKey: false,
});

// Compound indexes for primary query patterns
AuditLogSchema.index({ projectId: 1, createdAt: -1 });
AuditLogSchema.index({ userId: 1, createdAt: -1 });
AuditLogSchema.index({ category: 1, severity: 1, createdAt: -1 });
AuditLogSchema.index({ entityId: 1, createdAt: -1 });

// TTL: configurable retention — default 365 days
const TTL_DAYS = parseInt(process.env.AUDIT_LOG_TTL_DAYS || '365', 10);
AuditLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: TTL_DAYS * 24 * 60 * 60 });

export default mongoose.model<IAuditLog>('AuditLog', AuditLogSchema);
