import express from 'express';
import { getProjectAuditLog, getTranslationHistory, getAppAuditLog, getKeyHistory } from '../controllers/auditController.js';

const router = express.Router();

// Project-level audit log (any project member)
router.get('/project/:projectId', getProjectAuditLog);

// Single translation entity history
router.get('/translation/:entityId', getTranslationHistory);

// All audit events for a specific key (across all languages)
router.get('/project/:projectId/key/:key', getKeyHistory);

// System-wide app logs (system admin only)
router.get('/app', getAppAuditLog);

export default router;
