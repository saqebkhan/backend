import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import User from '../models/User.js';
import { sendVerificationEmail, sendPasswordResetEmail } from '../services/email.service.js';
import { audit } from '../services/audit.service.js';
import { AUDIT_CATEGORIES, AUDIT_TYPES } from '../constants/index.js';
import { logger } from '../utils/logger.js';

const generateToken = (id: string) => {
  return jwt.sign({ id }, process.env.JWT_SECRET || 'secret', { expiresIn: '30d' });
};

export const registerUser = async (req: Request, res: Response) => {
  const { email, password, username } = req.body;
  
  try {
    const userExists = await User.findOne({ email });

    if (userExists) {
      return res.status(400).json({ message: 'User already exists' });
    }

    if (username) {
      const usernameExists = await User.findOne({ username: new RegExp(`^${username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
      if (usernameExists) {
        return res.status(400).json({ message: 'Username is already taken' });
      }
    } else {
      return res.status(400).json({ message: 'Username is required' });
    }

    const verificationToken = crypto.randomBytes(32).toString('hex');
    const user = await User.create({ 
      email, 
      password, 
      username,
      verificationToken 
    });

    if (user) {
      // Send verification email — non-blocking so SMTP failures don't fail registration
      sendVerificationEmail(user.email, user.username, verificationToken)
        .then(() => logger.info(`Verification email sent to ${user.email}`))
        .catch(async (emailErr) => {
          logger.error(`Failed to send verification email to ${user.email}:`, emailErr);
          // In development: auto-verify the user so SMTP issues don't block testing
          if (process.env.NODE_ENV !== 'production') {
            logger.warn(`[DEV] Auto-verifying ${user.email} since SMTP is unavailable`);
            await User.findByIdAndUpdate(user._id, { isVerified: true, verificationToken: undefined });
          }
        });

      // Audit log (non-blocking)
      audit.log({
        type: AUDIT_TYPES.AUTH_REGISTER,
        category: AUDIT_CATEGORIES.AUTH,
        userId: user._id.toString(),
        metadata: { email: user.email },
      });

      res.status(201).json({
        message: 'Registration successful. Please check your email to verify your account.'
      });
    } else {
      res.status(400).json({ message: 'Invalid user data' });
    }
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
};

export const loginUser = async (req: Request, res: Response) => {
  const { username, password } = req.body;
  
  try {
    if (!username) {
      return res.status(400).json({ message: 'Username is required' });
    }

    // Case-insensitive search for username
    const escapedUsername = username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const user = await User.findOne({ username: new RegExp(`^${escapedUsername}$`, 'i') });

    if (!user || !(await user.comparePassword(password))) {
      return res.status(401).json({ message: 'Invalid username or password' });
    }

    if (!user.isVerified) {
      return res.status(401).json({ message: 'Please verify your email address before logging in.' });
    }

    res.json({
      _id: user._id,
      email: user.email,
      username: user.username,
      role: user.role,
      token: generateToken(user._id.toString()),
      companyName: user.companyName || '',
      companyLogo: user.companyLogo || '',
      companyTeamSize: user.companyTeamSize || '',
      hasOnboarded: user.hasOnboarded || false,
    });

    // Audit log (non-blocking)
    audit.log({
      type: AUDIT_TYPES.AUTH_LOGIN,
      category: AUDIT_CATEGORIES.AUTH,
      userId: user._id.toString(),
      metadata: { email: user.email },
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
};

export const verifyEmail = async (req: Request, res: Response) => {
  const token = String(req.query.token || '');

  try {
    const user = await User.findOne({ verificationToken: token });

    if (!user) {
      return res.status(400).json({ message: 'Invalid or expired verification token' });
    }

    user.isVerified = true;
    user.verificationToken = undefined as any;
    await user.save();

    res.json({ message: 'Email verified successfully. You can now log in.' });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
};

export const forgotPassword = async (req: Request, res: Response) => {
  const { email } = req.body;

  if (!email || typeof email !== 'string') {
    return res.status(400).json({ message: 'Please provide a valid email address.' });
  }

  try {
    // Escape regex special characters to prevent SyntaxError and NoSQL injection
    const escapedEmail = email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    
    // Case-insensitive search using escaped string
    const user = await User.findOne({ email: new RegExp(`^${escapedEmail}$`, 'i') });

    if (!user) {
      // For security reasons, don't reveal that the user doesn't exist
      return res.json({ message: 'If an account exists with that email, a reset link has been sent.' });
    }

    const resetToken = crypto.randomBytes(32).toString('hex');
    user.resetPasswordToken = resetToken;
    user.resetPasswordExpires = new Date(Date.now() + 3600000); // 1 hour
    await user.save();

    // Log for development
    const resetLink = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/reset-password?token=${resetToken}`;
    logger.info(`[DEV] Password reset link for ${email}: ${resetLink}`);

    // Send email asynchronously to avoid blocking the response and prevent timeouts
    sendPasswordResetEmail(user.email, user.username, resetToken).catch(error => {
      logger.error(`Failed to send password reset email to ${email}:`, error);
    });

    res.json({ message: 'If an account exists with that email, a reset link has been sent.' });
  } catch (error: any) {
    logger.error(`Error in forgotPassword for ${email}:`, error);
    res.status(500).json({ message: 'An internal error occurred. Please try again later.' });
  }
};

export const resetPassword = async (req: Request, res: Response) => {
  const { token, password } = req.body;

  try {
    const user = await User.findOne({
      resetPasswordToken: token,
      resetPasswordExpires: { $gt: Date.now() }
    });

    if (!user) {
      return res.status(400).json({ message: 'Invalid or expired reset token' });
    }

    user.password = password;
    user.resetPasswordToken = undefined as any;
    user.resetPasswordExpires = undefined as any;
    await user.save();

    res.json({ message: 'Password reset successful. You can now log in with your new password.' });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
};

export const onboardCompany = async (req: Request, res: Response) => {
  const { companyName, companyLogo, companyTeamSize } = req.body;
  const userId = (req as any).user?._id;

  try {
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    user.companyName = companyName || '';
    user.companyLogo = companyLogo || '';
    user.companyTeamSize = companyTeamSize || '';
    user.hasOnboarded = true;

    await user.save();

    res.json({
      _id: user._id,
      email: user.email,
      username: user.username,
      role: user.role,
      companyName: user.companyName,
      companyLogo: user.companyLogo,
      companyTeamSize: user.companyTeamSize,
      hasOnboarded: user.hasOnboarded,
    });
  } catch (error: any) {
    res.status(500).json({ message: error.message });
  }
};
