export const ROLES = {
  OWNER: 'OWNER',
  ADMIN: 'ADMIN',
  EDITOR: 'EDITOR',
  VIEWER: 'VIEWER'
} as const;

export const SYSTEM_ROLES = {
  ADMIN: 'ADMIN',
  USER: 'USER'
} as const;

export const TRANSLATION_STATUS = {
  DRAFT: 'DRAFT',
  AI_SUGGESTED: 'AI_SUGGESTED',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  OUTDATED: 'OUTDATED',
} as const;

export const REQUEST_ACTIONS = {
  CREATE: 'CREATE',
  UPDATE: 'UPDATE',
  DELETE: 'DELETE'
} as const;

export const ENVIRONMENTS = {
  DEVELOPMENT: 'DEVELOPMENT',
  PRODUCTION: 'PRODUCTION',
  PROD: 'PROD'
} as const;

export const INVITATION_STATUS = {
  PENDING: 'PENDING',
  ACCEPTED: 'ACCEPTED',
  REJECTED: 'REJECTED'
} as const;

export const API_KEY_PERMISSIONS = {
  READ_ONLY: 'READ_ONLY',
  ADMIN: 'ADMIN'
} as const;

export const API_KEY_STATUS = {
  EMPTY: 'EMPTY',
  RESTRICTED: 'RESTRICTED',
  ACTIVE: 'ACTIVE'
} as const;

export const DEFAULT_LANGUAGE = 'en';
export const DEFAULT_NAMESPACE = 'common';

export const AUDIT_CATEGORIES = {
  TRANSLATION: 'translation',
  AUTH: 'auth',
  PROJECT: 'project',
  AI: 'ai',
  IMPORT_EXPORT: 'import_export',
} as const;

export const AUDIT_SEVERITY = {
  INFO: 'info',
  WARNING: 'warning',
  ERROR: 'error',
} as const;

export const AUDIT_TYPES = {
  TRANSLATION_CREATE: 'translation_create',
  TRANSLATION_UPDATE: 'translation_update',
  TRANSLATION_APPROVE: 'translation_approve',
  TRANSLATION_REJECT: 'translation_reject',
  TRANSLATION_DELETE: 'translation_delete',
  KEY_RENAME: 'key_rename',
  KEY_DELETE: 'key_delete',
  BULK_UPLOAD: 'bulk_upload',
  AI_TRANSLATE: 'ai_translate',
  AUTH_LOGIN: 'auth_login',
  AUTH_REGISTER: 'auth_register',
  MEMBER_INVITE: 'member_invite',
  MEMBER_REMOVE: 'member_remove',
  LANGUAGE_ADD: 'language_add',
  LANGUAGE_REMOVE: 'language_remove',
  ENV_CREATE: 'env_create',
  ENV_DELETE: 'env_delete',
  API_FAILURE: 'api_failure',
} as const;
