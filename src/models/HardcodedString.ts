import mongoose, { Schema, Document } from 'mongoose';

export type HardcodedStatus = 'detected' | 'resolved' | 'dismissed' | 'applied';

export interface IHardcodedString extends Document {
  projectId: mongoose.Types.ObjectId;
  text: string;
  file: string;
  line: number;
  context: string;
  suggestedKey: string;
  resolvedKey?: string;
  status: HardcodedStatus;
  detectedAt: Date;
  resolvedAt?: Date;
}

const HardcodedStringSchema: Schema = new Schema({
  projectId:    { type: Schema.Types.ObjectId, ref: 'Project', required: true, index: true },
  text:         { type: String, required: true },
  file:         { type: String, required: true },
  line:         { type: Number, required: true, default: 0 },
  context:      { type: String, default: '' },
  suggestedKey: { type: String, default: '' },
  resolvedKey:  { type: String },
  status:       { type: String, enum: ['detected', 'resolved', 'dismissed', 'applied'], default: 'detected', index: true },
  detectedAt:   { type: Date, default: Date.now },
  resolvedAt:   { type: Date },
}, {
  timestamps: true,
  versionKey: false,
});

// Unique per project+file+line so repeat scans are idempotent (upsert)
HardcodedStringSchema.index({ projectId: 1, file: 1, line: 1, text: 1 }, { unique: true });

export default mongoose.model<IHardcodedString>('HardcodedString', HardcodedStringSchema);
