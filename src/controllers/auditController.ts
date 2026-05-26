import { Response } from 'express';
import mongoose from 'mongoose';
import { AuthRequest } from '../middleware/auth.js';
import AuditLog from '../models/AuditLog.js';
import ProjectMember from '../models/ProjectMember.js';
import { ROLES } from '../constants/index.js';
import { isPrivilegedRole } from '../utils/rbac.js';
import { logger } from '../utils/logger.js';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

function parseCursor(cursor?: string): Date | null {
  if (!cursor) return null;
  try {
    return new Date(Buffer.from(cursor, 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

function buildCursor(date: Date): string {
  return Buffer.from(date.toISOString()).toString('base64');
}

/**
 * GET /api/audit/project/:projectId
 * Returns paginated audit log for a project.
 * Query: type, category, severity, userId, startDate, endDate, cursor, limit
 */
export const getProjectAuditLog = async (req: AuthRequest, res: Response) => {
  try {
    const projectId = req.params.projectId as string;
    const {
      type, category, severity, userId, environment,
      startDate, endDate, cursor, sort,
      limit: limitParam,
    } = req.query;

    // RBAC: must be project member
    const membership = await ProjectMember.findOne({ projectId, userId: req.user!._id });
    if (!membership) return res.status(403).json({ message: 'Forbidden' });

    const limit = Math.min(parseInt(limitParam as string || String(DEFAULT_LIMIT), 10), MAX_LIMIT);
    const filter: Record<string, any> = { projectId: new mongoose.Types.ObjectId(projectId) };

    // Helper to parse comma-separated strings or arrays
    const parseMultiSelect = (param: any): string[] | null => {
      if (!param) return null;
      if (Array.isArray(param)) {
        return param.map(p => String(p).trim()).filter(Boolean);
      }
      if (typeof param === 'string') {
        return param.split(',').map(p => p.trim()).filter(Boolean);
      }
      return null;
    };

    const categories = parseMultiSelect(category);
    if (categories && categories.length > 0) {
      filter.category = { $in: categories };
    }

    const severities = parseMultiSelect(severity);
    if (severities && severities.length > 0) {
      filter.severity = { $in: severities };
    }

    const types = parseMultiSelect(type);
    if (types && types.length > 0) {
      filter.type = { $in: types };
    }

    const environments = parseMultiSelect(environment);
    if (environments && environments.length > 0) {
      filter['metadata.environment'] = { $in: environments };
    }

    const userIds = parseMultiSelect(userId);
    if (userIds && userIds.length > 0) {
      filter.userId = { $in: userIds.map(id => new mongoose.Types.ObjectId(id)) };
    }

    // Date range
    const dateFilter: Record<string, any> = {};
    if (startDate) dateFilter.$gte = new Date(startDate as string);
    if (endDate) dateFilter.$lte = new Date(endDate as string);
    if (Object.keys(dateFilter).length) filter.createdAt = dateFilter;

    // Sort order (default to newest -1)
    const sortOrder = sort === 'oldest' ? 1 : -1;

    // Cursor pagination (createdAt-based)
    const cursorDate = parseCursor(cursor as string);
    if (cursorDate) {
      if (sortOrder === -1) {
        filter.createdAt = { ...filter.createdAt, $lt: cursorDate };
      } else {
        filter.createdAt = { ...filter.createdAt, $gt: cursorDate };
      }
    }

    const logs = await AuditLog.find(filter)
      .sort({ createdAt: sortOrder })
      .limit(limit + 1) // fetch one extra to determine hasMore
      .populate('userId', 'name email')
      .lean();

    const hasMore = logs.length > limit;
    const results = hasMore ? logs.slice(0, limit) : logs;
    const nextCursor = hasMore && results.length > 0 && (results[results.length - 1] as any).createdAt
      ? buildCursor(new Date((results[results.length - 1] as any).createdAt))
      : null;

    res.json({ logs: results, hasMore, nextCursor });
  } catch (err: any) {
    logger.error('getProjectAuditLog error:', err);
    res.status(500).json({ message: err.message });
  }
};

/**
 * GET /api/audit/translation/:entityId
 * Returns audit history for a specific translation entity.
 */
export const getTranslationHistory = async (req: AuthRequest, res: Response) => {
  try {
    const entityId = req.params.entityId as string;
    const { limit: limitParam } = req.query;
    const limit = Math.min(parseInt(limitParam as string || '50', 10), 100);

    const logs = await AuditLog.find({
      entityId: new mongoose.Types.ObjectId(entityId),
      entityType: 'Translation',
    })
      .sort({ createdAt: -1 })
      .limit(limit)
      .populate('userId', 'name email')
      .lean();

    res.json({ logs });
  } catch (err: any) {
    logger.error('getTranslationHistory error:', err);
    res.status(500).json({ message: err.message });
  }
};

/**
 * GET /api/audit/project/:projectId/key/:key
 * Returns audit history for all events touching a specific key (create, update, approve, reject, rename, delete).
 */
export const getKeyHistory = async (req: AuthRequest, res: Response) => {
  try {
    const { projectId, key } = req.params as { projectId: string; key: string };
    const { limit: limitParam } = req.query;
    const limit = Math.min(parseInt(limitParam as string || '100', 10), 200);

    // RBAC: must be project member
    const membership = await ProjectMember.findOne({ projectId, userId: req.user!._id });
    if (!membership) return res.status(403).json({ message: 'Forbidden' });

    const decodedKey = decodeURIComponent(key);

    // Fetch logs where the key appears in metadata.key OR metadata.oldKey (renames)
    const logs = await AuditLog.find({
      projectId: new mongoose.Types.ObjectId(projectId),
      $or: [
        { 'metadata.key': decodedKey },
        { 'metadata.oldKey': decodedKey },
        { 'metadata.newKey': decodedKey },
      ]
    })
      .sort({ createdAt: -1 })
      .limit(limit)
      .populate('userId', 'name email username')
      .lean();

    res.json({ logs });
  } catch (err: any) {
    logger.error('getKeyHistory error:', err);
    res.status(500).json({ message: err.message });
  }
};

/**
 * GET /api/audit/app
 * Admin-only: system-level events (auth, api_failure).
 * Query: severity, category, search, startDate, endDate, cursor, limit
 */
export const getAppAuditLog = async (req: AuthRequest, res: Response) => {
  try {
    // System admin check (User.role === 'ADMIN')
    if ((req.user as any)?.role !== 'ADMIN') {
      return res.status(403).json({ message: 'System admin access required' });
    }

    const {
      severity, category, startDate, endDate, cursor,
      limit: limitParam,
    } = req.query;

    const limit = Math.min(parseInt(limitParam as string || String(DEFAULT_LIMIT), 10), MAX_LIMIT);
    const filter: Record<string, any> = {};

    if (severity) filter.severity = severity;
    if (category) filter.category = category;

    const dateFilter: Record<string, any> = {};
    if (startDate) dateFilter.$gte = new Date(startDate as string);
    if (endDate) dateFilter.$lte = new Date(endDate as string);
    if (Object.keys(dateFilter).length) filter.createdAt = dateFilter;

    const cursorDate = parseCursor(cursor as string);
    if (cursorDate) filter.createdAt = { ...filter.createdAt, $lt: cursorDate };

    const logs = await AuditLog.find(filter)
      .sort({ createdAt: -1 })
      .limit(limit + 1)
      .populate('userId', 'name email')
      .lean();

    const hasMore = logs.length > limit;
    const results = hasMore ? logs.slice(0, limit) : logs;
    const nextCursor = hasMore && results.length > 0 && (results[results.length - 1] as any).createdAt
      ? buildCursor(new Date((results[results.length - 1] as any).createdAt))
      : null;

    res.json({ logs: results, hasMore, nextCursor });
  } catch (err: any) {
    logger.error('getAppAuditLog error:', err);
    res.status(500).json({ message: err.message });
  }
};
