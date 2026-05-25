import mongoose, { Schema, Document } from 'mongoose';
import bcrypt from 'bcryptjs';
import { SYSTEM_ROLES } from '../constants/index.js';

export interface IUser extends Document {
  email: string;
  username: string;
  password?: string;
  role: typeof SYSTEM_ROLES[keyof typeof SYSTEM_ROLES];
  isVerified: boolean;
  verificationToken?: string;
  resetPasswordToken?: string;
  resetPasswordExpires?: Date;
  comparePassword(password: string): Promise<boolean>;
  companyName?: string;
  companyLogo?: string;
  companyTeamSize?: string;
  hasOnboarded?: boolean;
}

const UserSchema: Schema = new Schema({
  email: { type: String, required: true, unique: true },
  username: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  role: { type: String, enum: Object.values(SYSTEM_ROLES), default: SYSTEM_ROLES.USER },
  isVerified: { type: Boolean, default: false },
  verificationToken: { type: String },
  resetPasswordToken: { type: String },
  resetPasswordExpires: { type: Date },
  companyName: { type: String },
  companyLogo: { type: String },
  companyTeamSize: { type: String },
  hasOnboarded: { type: Boolean, default: false }
}, { timestamps: true });

UserSchema.pre<IUser>('save', async function() {
  if (!this.isModified('password')) return;
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password!, salt);
});

UserSchema.methods.comparePassword = async function(password: string): Promise<boolean> {
  return await bcrypt.compare(password, this.password!);
};

export default mongoose.model<IUser>('User', UserSchema);
