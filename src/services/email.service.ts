import nodemailer from 'nodemailer';
import { Resend } from 'resend';
import { logger } from '../utils/logger.js';

// ─── Resend (PRIMARY) ─────────────────────────────────────────────────────────
// Free tier: up to 100 emails/day, sends from onboarding@resend.dev to anyone
const getResend = () => {
  if (!process.env.RESEND_API_KEY) return null;
  return new Resend(process.env.RESEND_API_KEY);
};

// ─── Gmail SMTP (FALLBACK) ────────────────────────────────────────────────────
const getTransporter = () => {
  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    return nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 587,
      secure: false, // STARTTLS — more reliable than 465/SSL, avoids IPv6 issues
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
      tls: { rejectUnauthorized: false }
    });
  }
  return null;
};

const RESEND_FROM = 'Locale Flow <onboarding@resend.dev>';
const SMTP_FROM = `"Locale Flow" <${process.env.SMTP_USER || 'noreply@localeflow.dev'}>`;

// ─── Generic send helper ──────────────────────────────────────────────────────
// Tries Resend first (no SMTP issues), falls back to Gmail SMTP
const sendEmail = async (to: string, subject: string, html: string): Promise<void> => {
  const resend = getResend();
  if (resend) {
    try {
      await resend.emails.send({ from: RESEND_FROM, to, subject, html });
      logger.info(`✅ Email sent via Resend to ${to}`);
      return;
    } catch (err: any) {
      logger.warn(`⚠️ Resend failed for ${to}, trying SMTP fallback... ${err?.message}`);
    }
  }

  const transporter = getTransporter();
  if (transporter) {
    await transporter.sendMail({ from: SMTP_FROM, to, subject, html });
    logger.info(`✅ Email sent via SMTP to ${to}`);
    return;
  }

  throw new Error('No email provider configured (RESEND_API_KEY or SMTP credentials missing)');
};

// ─── Startup check (informational only) ──────────────────────────────────────
const transporter = getTransporter();
if (transporter) {
  transporter.verify((error) => {
    if (error) logger.warn('⚠️ Gmail SMTP unavailable (Resend is primary, this is fine):', error.message);
    else logger.info('✅ Gmail SMTP also available as fallback');
  });
}
if (!process.env.RESEND_API_KEY) {
  logger.warn('⚠️ RESEND_API_KEY not set — email will fall back to SMTP only');
}

// ─── Email functions ──────────────────────────────────────────────────────────

export const sendVerificationEmail = async (email: string, name: string, token: string): Promise<void> => {
  const verifyLink = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/verify-email?token=${token}`;
  const html = `
    <div style="font-family: sans-serif; padding: 20px; border: 1px solid #eee; border-radius: 10px; max-width: 600px;">
      <h2 style="color: #6366f1;">Verify Your Email</h2>
      <p>Hi ${name},</p>
      <p>Welcome to <b>Locale Flow</b>! Please click the button below to verify your email address and get started.</p>
      <a href="${verifyLink}" style="display: inline-block; background: #6366f1; color: white; padding: 12px 25px; border-radius: 8px; text-decoration: none; font-weight: bold; margin: 20px 0;">Verify Email</a>
      <p style="color: #64748b; font-size: 12px;">If you didn't create an account, you can safely ignore this email.</p>
    </div>
  `;
  await sendEmail(email, '📧 Verify your email for Locale Flow', html);
};

export const sendInvitationEmail = async (email: string, projectDetail: any, role: string, token: string): Promise<void> => {
  const inviteLink = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/accept-invitation?token=${token}`;
  const html = `
    <div style="font-family: sans-serif; padding: 20px; border: 1px solid #eee; border-radius: 10px; max-width: 600px;">
      <h2 style="color: #6366f1;">Join the Team</h2>
      <p>You've been invited to join <b>${projectDetail.name}</b> as an <b>${role}</b>.</p>
      <a href="${inviteLink}" style="display: inline-block; background: #6366f1; color: white; padding: 12px 25px; border-radius: 8px; text-decoration: none; font-weight: bold; margin: 20px 0;">Accept Invitation</a>
    </div>
  `;
  await sendEmail(email, `🚀 Join the team at "${projectDetail.name}"`, html);
};

export const sendApprovalEmail = async (adminEmail: string, projectDetail: any, translation: any): Promise<void> => {
  if (!projectDetail?._id || !translation?._id) {
    console.error('Missing project or translation detail for email');
    return;
  }
  const approvalLink = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/project/${projectDetail._id}?approve=${translation._id}`;
  const html = `
    <div style="font-family: sans-serif; padding: 20px; border: 1px solid #eee; border-radius: 10px; max-width: 600px;">
      <h2 style="color: #6366f1;">Approval Required</h2>
      <p>A new translation key has been added to <b>${projectDetail.name}</b>.</p>
      <div style="background: #f8fafc; padding: 15px; border-radius: 8px; margin: 20px 0;">
        <p style="margin: 0; color: #64748b; font-size: 10px; text-transform: uppercase; font-weight: bold;">Key</p>
        <p style="margin: 5px 0 15px; font-family: monospace;">${translation.key}</p>
        <p style="margin: 0; color: #64748b; font-size: 10px; text-transform: uppercase; font-weight: bold;">Value (${translation.language})</p>
        <p style="margin: 5px 0;">${translation.value}</p>
      </div>
      <a href="${approvalLink}" style="display: inline-block; background: #6366f1; color: white; padding: 12px 25px; border-radius: 8px; text-decoration: none; font-weight: bold;">Review and Approve</a>
    </div>
  `;
  await sendEmail(adminEmail, `⚠️ Approval Required: "${translation.key}"`, html);
};

export const sendPasswordResetEmail = async (email: string, name: string, token: string): Promise<void> => {
  const resetLink = `${process.env.FRONTEND_URL || 'http://localhost:5173'}/reset-password?token=${token}`;
  logger.info(`[DEV] Password reset link for ${email}: ${resetLink}`);
  const html = `
    <div style="font-family: sans-serif; padding: 20px; border: 1px solid #eee; border-radius: 10px; max-width: 600px;">
      <h2 style="color: #ef4444;">Reset Your Password</h2>
      <p>Hi ${name},</p>
      <p>We received a request to reset your password for <b>Locale Flow</b>.</p>
      <p>Click the button below to set a new password. This link will expire in 1 hour.</p>
      <a href="${resetLink}" style="display: inline-block; background: #ef4444; color: white; padding: 12px 25px; border-radius: 8px; text-decoration: none; font-weight: bold; margin: 20px 0;">Reset Password</a>
      <p style="color: #64748b; font-size: 12px;">If you didn't request this, you can safely ignore this email.</p>
    </div>
  `;
  await sendEmail(email, '🔒 Password Reset Request', html);
};
