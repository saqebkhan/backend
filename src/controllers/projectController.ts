import { Request, Response } from 'express';
import { AuthRequest } from '../middleware/auth.js';
import Project from '../models/Project.js';
import MissingTranslation from '../models/MissingTranslation.js';
import HardcodedString from '../models/HardcodedString.js';
import User from '../models/User.js';
import Invitation from '../models/Invitation.js';
import ProjectMember from '../models/ProjectMember.js';
import ApiKey from '../models/ApiKey.js';
import Translation from '../models/Translation.js';
import { generateApiKey, decrypt, rotateApiKey } from '../services/apiKey.service.js';
import { sendInvitationEmail } from '../services/email.service.js';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { ROLES, INVITATION_STATUS, API_KEY_STATUS, ENVIRONMENTS, API_KEY_PERMISSIONS, TRANSLATION_STATUS, REQUEST_ACTIONS, AUDIT_TYPES, AUDIT_CATEGORIES, AUDIT_SEVERITY } from '../constants/index.js';
import { isPrivilegedRole } from '../utils/rbac.js';
import { logger } from '../utils/logger.js';
import { audit } from '../services/audit.service.js';
import type { ApiKeyRequest } from '../middleware/apiKeyAuth.js';

export const createProject = async (req: AuthRequest, res: Response) => {
  const { name, description, defaultLanguage } = req.body;
  const project = await Project.create({
    name,
    description,
    defaultLanguage,
    owner: req.user!._id
  });

  // Add the creator as an OWNER in the members table
  await ProjectMember.create({
    projectId: project._id,
    userId: req.user!._id,
    role: ROLES.OWNER
  });

  // Automatically generate an initial development read-only key
  const { rawKey } = await generateApiKey(
    project._id.toString(),
    'Initial Development Key',
    API_KEY_PERMISSIONS.READ_ONLY,
    ENVIRONMENTS.DEVELOPMENT
  );

  res.status(201).json({ project, initialApiKey: rawKey });
};

export const getProjects = async (req: AuthRequest, res: Response) => {
  // Fetch projects where the user is a member
  const memberships = await ProjectMember.find({ userId: req.user!._id }).populate('projectId');
  const projects = memberships.map(m => m.projectId).filter(p => p !== null);
  res.json(projects);
};

export const getProjectKeys = async (req: AuthRequest, res: Response) => {
  const projectId = req.params.id as string;
  const requesterMembership = await ProjectMember.findOne({ projectId, userId: req.user!._id });
  const isPrivileged = requesterMembership && (requesterMembership.role === ROLES.OWNER || requesterMembership.role === ROLES.ADMIN);

  // We want to return a status for EACH environment in the project
  const project = await Project.findById(projectId);
  if (!project) return res.status(404).json({ message: 'Project not found' });

  const environments = project.environments || [ENVIRONMENTS.DEVELOPMENT];
  const keys = await ApiKey.find({ projectId }).select('-keyHash');
  
  const response = environments.map(env => {
    const key = keys.find(k => k.environment === env);
    if (!key) return { environment: env, status: API_KEY_STATUS.EMPTY };

    const isRestricted = project.restrictedEnvironments?.includes(env);
    // Non-admins can only see restricted keys if privileged
    if (isRestricted && !isPrivileged) {
      return { 
        _id: key._id,
        environment: env, 
        name: key.name, 
        status: API_KEY_STATUS.RESTRICTED,
        key: '•••••••••••••••• (Admin Only)'
      };
    }

    const keyObj = key.toObject() as any;
    if (!keyObj.encryptedKey) {
      keyObj.key = 'Legacy Key (Regenerate to View)';
    } else {
      try {
        keyObj.key = decrypt(keyObj.encryptedKey);
      } catch (e) {
        keyObj.key = 'Decryption Error';
      }
    }
    delete keyObj.encryptedKey;
    return { ...keyObj, status: API_KEY_STATUS.ACTIVE };
  });

  res.json(response);
};

export const createNewKey = async (req: AuthRequest, res: Response) => {
  const { environment, permission = API_KEY_PERMISSIONS.READ_ONLY } = req.body;
  const projectId = req.params.id as string;
  const project = await Project.findById(projectId);
  if (!project) return res.status(404).json({ message: 'Project not found' });

  // Check if a key already exists for this environment
  const existingKey = await ApiKey.findOne({ projectId, environment });
  if (existingKey) {
    return res.status(400).json({ 
      message: `A key for the ${environment} environment already exists. Use the Rotate function to change it.` 
    });
  }

  try {
    const { rawKey, apiKey } = await generateApiKey(
      projectId,
      `${environment.charAt(0) + environment.slice(1).toLowerCase()} SDK Key`,
      permission,
      environment
    );
    res.status(201).json({ rawKey, apiKey });
  } catch (err: any) {
    res.status(500).json({ message: 'Failed to provision key: ' + err.message });
  }
};

export const addEnvironment = async (req: AuthRequest, res: Response) => {
  const { name } = req.body;
  const projectId = req.params.id as string;

  if (!name || name.trim() === '') {
    return res.status(400).json({ message: 'Environment name is required' });
  }

  const project = await Project.findById(projectId);
  if (!project) return res.status(404).json({ message: 'Project not found' });

  // Prevent duplicates (case insensitive)
  if (project.environments.some(e => e.toUpperCase() === name.toUpperCase())) {
    return res.status(400).json({ message: 'Environment already exists' });
  }

  const cleanName = name.trim();
  project.environments.push(cleanName);
  await project.save();

  // Fire-and-forget log
  audit.log({
    type: AUDIT_TYPES.ENV_CREATE,
    category: AUDIT_CATEGORIES.PROJECT,
    severity: AUDIT_SEVERITY.INFO,
    userId: req.user!._id.toString(),
    projectId,
    metadata: { environment: cleanName }
  });

  res.status(201).json(project.environments);
};

export const removeEnvironment = async (req: AuthRequest, res: Response) => {
  const name = req.params.name as string;
  const projectId = req.params.id as string;

  if (name === ENVIRONMENTS.DEVELOPMENT) {
    return res.status(400).json({ message: 'Cannot delete the default DEVELOPMENT environment' });
  }

  const project = await Project.findById(projectId);
  if (!project) return res.status(404).json({ message: 'Project not found' });

  if (!project.environments.includes(name)) {
    return res.status(404).json({ message: 'Environment not found' });
  }

  // Remove from array
  project.environments = project.environments.filter(e => e !== name);
  await project.save();

  // Cleanup: Delete API keys for this environment
  await ApiKey.deleteMany({ projectId, environment: name });

  // Fire-and-forget log
  audit.log({
    type: AUDIT_TYPES.ENV_DELETE,
    category: AUDIT_CATEGORIES.PROJECT,
    severity: AUDIT_SEVERITY.WARNING,
    userId: req.user!._id.toString(),
    projectId,
    metadata: { environment: name }
  });

  res.json({ message: 'Environment removed', environments: project.environments });
};

export const toggleEnvironmentRestriction = async (req: AuthRequest, res: Response) => {
  const name = req.params.name as string;
  const projectId = req.params.id as string;
  const { restrict } = req.body;

  const project = await Project.findById(projectId);
  if (!project) return res.status(404).json({ message: 'Project not found' });

  if (!project.environments.includes(name)) {
    return res.status(404).json({ message: 'Environment not found' });
  }

  const currentlyRestricted = project.restrictedEnvironments.includes(name);

  if (restrict && !currentlyRestricted) {
    project.restrictedEnvironments.push(name);
  } else if (!restrict && currentlyRestricted) {
    project.restrictedEnvironments = project.restrictedEnvironments.filter(e => e !== name);
  }

  await project.save();

  // Fire-and-forget log using env_create (since it is an env setting change)
  audit.log({
    type: AUDIT_TYPES.ENV_CREATE,
    category: AUDIT_CATEGORIES.PROJECT,
    severity: AUDIT_SEVERITY.WARNING,
    userId: req.user!._id.toString(),
    projectId,
    metadata: { environment: name, restricted: restrict }
  });

  res.json({ message: `Environment ${restrict ? 'restricted' : 'unrestricted'}`, restrictedEnvironments: project.restrictedEnvironments });
};

export const getProjectDetails = async (req: AuthRequest, res: Response) => {
  const project = await Project.findById(req.params.id);
  if (!project) return res.status(404).json({ message: 'Project not found' });
  res.json(project);
};

export const updateProject = async (req: AuthRequest, res: Response) => {
  const project = await Project.findByIdAndUpdate(req.params.id, req.body, { new: true });
  if (!project) return res.status(404).json({ message: 'Project not found' });
  res.json(project);
};

export const inviteMember = async (req: AuthRequest, res: Response) => {
  const { email, role } = req.body;
  const projectId = req.params.id as string;

  // Check if already a member
  const invitedUser = await User.findOne({ email });
  if (invitedUser) {
    const existingMember = await ProjectMember.findOne({ projectId, userId: invitedUser._id });
    if (existingMember) return res.status(400).json({ message: 'User is already a member' });
  }

  // Create invitation
  const token = crypto.randomBytes(32).toString('hex');
  const invitation = await Invitation.create({
    projectId,
    email,
    role,
    invitedBy: req.user!._id,
    token
  });

  // Fetch project name for the email
  const project = await Project.findById(projectId);

  // Fire-and-forget log
  audit.log({
    type: AUDIT_TYPES.MEMBER_INVITE,
    category: AUDIT_CATEGORIES.PROJECT,
    severity: AUDIT_SEVERITY.INFO,
    userId: req.user!._id.toString(),
    projectId,
    metadata: { email, role }
  });

  // Send the invitation email
  try {
    await sendInvitationEmail(email, project, role, token);
    res.status(201).json({ message: 'Invitation sent', invitation });
  } catch (error: any) {
    logger.error('Failed to send invitation email:', error);
    res.status(500).json({ 
      message: 'Invitation recorded but email failed: ' + (error.message || 'Unknown error'),
      invitation 
    });
  }
};

export const getProjectMembers = async (req: AuthRequest, res: Response) => {
  const projectId = req.params.id as string;
  const members = await ProjectMember.find({ projectId }).populate('userId', 'email username');
  res.json(members);
};

export const acceptInvitation = async (req: AuthRequest, res: Response) => {
  const token = req.params.token as string;
  const invitation = await Invitation.findOne({ token, status: INVITATION_STATUS.PENDING });

  if (!invitation) {
    return res.status(404).json({ message: 'Invitation not found or already processed' });
  }

  // Ensure the logged-in user matches the invited email (optional but recommended)
  // if (invitation.email !== req.user!.email) { ... }

  // Create project membership
  await ProjectMember.create({
    projectId: invitation.projectId,
    userId: req.user!._id,
    role: invitation.role
  });

  // Update invitation status
  invitation.status = INVITATION_STATUS.ACCEPTED;
  await invitation.save();

  res.json({ message: 'Invitation accepted', projectId: invitation.projectId });
};

export const getInvitation = async (req: Request, res: Response) => {
  const token = req.params.token as string;
  const invitation = await Invitation.findOne({ token, status: INVITATION_STATUS.PENDING }).populate('projectId', 'name');

  if (!invitation) {
    return res.status(404).json({ message: 'Invitation not found or already processed' });
  }

  res.json(invitation);
};

export const joinByInvitation = async (req: Request, res: Response) => {
  const token = req.params.token as string;
  const { username, password } = req.body;
  
  const invitation = await Invitation.findOne({ token, status: INVITATION_STATUS.PENDING });
  if (!invitation) {
    return res.status(404).json({ message: 'Invitation not found' });
  }

  // Validate username uniqueness if provided
  if (username) {
    const usernameExists = await User.findOne({ username: new RegExp(`^${username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
    if (usernameExists && usernameExists.email !== invitation.email) {
      return res.status(400).json({ message: 'Username is already taken' });
    }
  }

  // Create or Update user
  let user = await User.findOne({ email: invitation.email });
  if (!user) {
    user = await User.create({
      email: invitation.email,
      password,
      username: username || invitation.email.split('@')[0],
      isVerified: true
    });
  } else {
    // If user exists, update their password and mark as verified
    user.password = password;
    user.isVerified = true;
    if (username) user.username = username;
    await user.save();
  }

  // Add to project
  await ProjectMember.create({
    projectId: invitation.projectId,
    userId: user._id,
    role: invitation.role
  });

  invitation.status = INVITATION_STATUS.ACCEPTED;
  await invitation.save();

  // Generate JWT for immediate login (using 'id' to match protect middleware)
  const jwtToken = jwt.sign({ id: user._id }, process.env.JWT_SECRET || 'secret');
  
  res.json({ 
    message: 'Welcome to the team!', 
    projectId: invitation.projectId,
    user: { _id: user._id, email: user.email, username: user.username, token: jwtToken }
  });
};

export const updateMemberRole = async (req: AuthRequest, res: Response) => {
  const projectId = req.params.id as string;
  const memberId = req.params.memberId as string;
  const { role } = req.body;

  // RBAC Check: Only Admin/Owner can change roles
  const requesterMembership = await ProjectMember.findOne({ projectId, userId: req.user!._id });
  if (!requesterMembership || !isPrivilegedRole(requesterMembership.role)) {
    return res.status(403).json({ message: 'Forbidden: Only Admins can change roles' });
  }

  const member = await ProjectMember.findByIdAndUpdate(memberId, { role }, { new: true });
  if (!member) return res.status(404).json({ message: 'Member not found' });

  // Fire-and-forget log
  audit.log({
    type: AUDIT_TYPES.MEMBER_INVITE, // or a more custom type if desired, keeping consistent
    category: AUDIT_CATEGORIES.PROJECT,
    severity: AUDIT_SEVERITY.INFO,
    userId: req.user!._id.toString(),
    projectId,
    metadata: { memberId, role }
  });

  res.json(member);
};

export const removeMember = async (req: AuthRequest, res: Response) => {
  const projectId = req.params.id as string;
  const memberId = req.params.memberId as string;

  // RBAC Check: Only Admin/Owner can remove members
  const requesterMembership = await ProjectMember.findOne({ projectId, userId: req.user!._id });
  if (!requesterMembership || !isPrivilegedRole(requesterMembership.role)) {
    return res.status(403).json({ message: 'Forbidden: Only Admins can remove members' });
  }

  const member = await ProjectMember.findById(memberId);
  if (!member) return res.status(404).json({ message: 'Member not found' });

  if (member.role === ROLES.OWNER) {
    return res.status(400).json({ message: 'Cannot remove the project owner' });
  }

  await ProjectMember.findByIdAndDelete(memberId);

  // Fire-and-forget log
  audit.log({
    type: AUDIT_TYPES.MEMBER_REMOVE,
    category: AUDIT_CATEGORIES.PROJECT,
    severity: AUDIT_SEVERITY.WARNING,
    userId: req.user!._id.toString(),
    projectId,
    metadata: { memberId, userId: member.userId }
  });

  res.json({ message: 'Member removed from project' });
};

export const deleteApiKey = async (req: AuthRequest, res: Response) => {
  const projectId = req.params.id as string;
  const keyId = req.params.keyId as string;

  // RBAC Check
  const requesterMembership = await ProjectMember.findOne({ projectId, userId: req.user!._id });
  if (!requesterMembership || !isPrivilegedRole(requesterMembership.role)) {
    return res.status(403).json({ message: 'Forbidden: Only Admins can delete API keys' });
  }

  const key = await ApiKey.findOneAndDelete({ _id: keyId, projectId });
  if (!key) return res.status(404).json({ message: 'API Key not found' });

  // Fire-and-forget log
  audit.log({
    type: AUDIT_TYPES.KEY_DELETE,
    category: AUDIT_CATEGORIES.PROJECT,
    severity: AUDIT_SEVERITY.WARNING,
    userId: req.user!._id.toString(),
    projectId,
    metadata: { keyId, keyName: key.name, environment: key.environment }
  });

  res.json({ message: 'API Key deleted successfully' });
};

export const rotateKey = async (req: AuthRequest, res: Response) => {
  const projectId = req.params.id as string;
  const keyId = req.params.keyId as string;

  // RBAC Check
  const requesterMembership = await ProjectMember.findOne({ projectId, userId: req.user!._id });
  if (!requesterMembership || !isPrivilegedRole(requesterMembership.role)) {
    return res.status(403).json({ message: 'Forbidden: Only Admins can rotate API keys' });
  }

  try {
    const { rawKey, apiKey } = await rotateApiKey(keyId);

    // Fire-and-forget log
    audit.log({
      type: AUDIT_TYPES.KEY_RENAME,
      category: AUDIT_CATEGORIES.PROJECT,
      severity: AUDIT_SEVERITY.INFO,
      userId: req.user!._id.toString(),
      projectId,
      metadata: { keyId, keyName: apiKey.name, environment: apiKey.environment }
    });

    res.json({ rawKey, apiKey });
  } catch (err: any) {
    res.status(400).json({ message: err.message });
  }
};
export const getContentGaps = async (req: AuthRequest, res: Response) => {
  try {
    const projectId = req.params.id as string;
    const project = await Project.findById(projectId);
    if (!project) return res.status(404).json({ message: 'Project not found' });

    const languages = project.languages;
    
    // Find all translations for this project
    const translations = await Translation.find({ projectId, isArchived: false });
    
    // Group by key
    const keyGroups: Record<string, string[]> = {};
    translations.forEach(t => {
      if (!t.key) return;
      if (!keyGroups[t.key]) keyGroups[t.key] = [];
      keyGroups[t.key]!.push(t.language);
    });

    const gaps: any[] = [];
    
    // For each key group, check which languages are missing
    Object.entries(keyGroups).forEach(([key, presentLangs]) => {
      const missingLangs = languages.filter(l => !presentLangs.includes(l));
      if (missingLangs.length > 0) {
        gaps.push({
          key,
          missingLanguages: missingLangs,
          presentCount: presentLangs.length,
          totalRequired: languages.length
        });
      }
    });

    res.json(gaps);
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

export const getMissingKeys = async (req: AuthRequest, res: Response) => {
  try {
    const projectId = req.params.id as string;
    const missingKeys = await MissingTranslation.find({ projectId })
      .sort({ count: -1 }) // Most frequent first
      .limit(100);

    const validMissingKeys = [];
    for (const mk of missingKeys) {
      const exists = await Translation.exists({
        projectId,
        namespace: mk.namespace,
        key: mk.key
      });
      if (exists) {
        await MissingTranslation.deleteOne({ _id: mk._id });
      } else {
        validMissingKeys.push(mk);
      }
    }

    res.json(validMissingKeys.slice(0, 50));
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};
export const getKeyMissingEnvironments = async (req: AuthRequest, res: Response) => {
  try {
    const projectId = req.params.id as string;
    const { key, namespace } = req.query;
    const project = await Project.findById(projectId);
    if (!project) return res.status(404).json({ message: 'Project not found' });

    // Find environments where this key exists
    const existingEnvs = await Translation.distinct('environment', {
      projectId,
      key: key as string,
      namespace: namespace as string,
      isArchived: false
    });

    const missingEnvs = project.environments.filter(env => !existingEnvs.includes(env));
    res.json(missingEnvs);
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

export const duplicateKeyToEnvironment = async (req: AuthRequest, res: Response) => {
  try {
    const projectId = req.params.id as string;
    const { key, namespace, sourceEnv, targetEnv } = req.body;

    const project = await Project.findById(projectId);
    if (!project) return res.status(404).json({ message: 'Project not found' });

    if (!project.environments.includes(targetEnv)) {
      return res.status(400).json({ message: 'Target environment does not exist in project' });
    }

    const requesterMembership = await ProjectMember.findOne({ projectId, userId: req.user!._id });
    const isRestrictedTarget = project.restrictedEnvironments?.includes(targetEnv);
    const isEditor = requesterMembership?.role === ROLES.EDITOR;
    const forcePending = isRestrictedTarget && isEditor;

    // Get translations from source env
    const sourceTranslations = await Translation.find({
      projectId,
      key,
      namespace,
      environment: sourceEnv,
      isArchived: false
    });

    if (sourceTranslations.length === 0) {
      return res.status(404).json({ message: 'No translations found in source environment' });
    }

    // Prepare duplicates for target env
    const duplicates = sourceTranslations.map(t => {
      const obj = t.toObject() as any;
      delete obj._id;
      delete obj.createdAt;
      delete obj.updatedAt;
      
      const newStatus = forcePending ? TRANSLATION_STATUS.PENDING_APPROVAL : t.status;
      
      return {
        ...obj,
        environment: targetEnv,
        status: newStatus,
        requestedAction: forcePending ? REQUEST_ACTIONS.CREATE : undefined as any,
        requestedBy: forcePending ? req.user!._id : undefined as any
      };
    });

    await Translation.insertMany(duplicates);
    res.json({ message: `Successfully duplicated ${duplicates.length} translations to ${targetEnv}` });
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

// ─── Hardcoded String Detection ──────────────────────────────────────────────

/**
 * GET /api/projects/:id/hardcoded-strings
 * Dashboard: returns all detected (non-dismissed, non-resolved) hardcoded strings.
 */
export const getHardcodedStrings = async (req: AuthRequest, res: Response) => {
  try {
    const projectId = req.params.id as string;
    const { status = 'detected' } = req.query;
    const items = await HardcodedString.find({ projectId, status })
      .sort({ detectedAt: -1 })
      .limit(200);
    res.json(items);
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

/**
 * PATCH /api/projects/:id/hardcoded-strings/:itemId
 * Dashboard: set status to 'resolved' or 'dismissed'.
 */
export const getDetectedHardcodedStrings = async (req: ApiKeyRequest, res: Response) => {
  try {
    const projectId = req.apiKey?.projectId;
    if (!projectId) return res.status(403).json({ message: 'Project context missing' });
    const items = await HardcodedString.find({ projectId, status: 'detected' })
      .sort({ detectedAt: -1 })
      .limit(500);
    res.json(items);
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

/**
 * PATCH /api/projects/:id/hardcoded-strings/:itemId
 * Dashboard: set status to 'resolved' or 'dismissed'.
 */
export const updateHardcodedStringStatus = async (req: AuthRequest, res: Response) => {
  try {
    const { itemId } = req.params;
    const { status, resolvedKey } = req.body as { status: 'resolved' | 'dismissed', resolvedKey?: string };
    if (!['resolved', 'dismissed'].includes(status)) {
      return res.status(400).json({ message: 'status must be resolved or dismissed' });
    }
    
    const updateData: any = { status, resolvedAt: new Date() };
    if (status === 'resolved' && resolvedKey) {
      updateData.resolvedKey = resolvedKey;
    }

    const item = await HardcodedString.findByIdAndUpdate(
      itemId,
      updateData,
      { new: true }
    );
    if (!item) return res.status(404).json({ message: 'Not found' });
    res.json(item);
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

/**
 * POST /api/v1/sdk/hardcoded-report/auto-fix
 * CLI Endpoint: Takes hardcoded string IDs, auto-resolves them by generating keys, 
 * saves them as translations, and marks them as resolved. Returns the generated keys.
 */
export const autoFixHardcodedStrings = async (req: ApiKeyRequest, res: Response) => {
  try {
    const { itemIds } = req.body;
    if (!Array.isArray(itemIds) || itemIds.length === 0) {
      return res.status(400).json({ message: 'itemIds must be a non-empty array' });
    }

    const projectId = req.apiKey?.projectId;
    if (!projectId) return res.status(403).json({ message: 'Project context missing' });
    
    const project = await Project.findById(projectId);
    if (!project) return res.status(404).json({ message: 'Project not found' });

    // Fetch the items
    const items = await HardcodedString.find({ _id: { $in: itemIds }, projectId, status: 'detected' });
    if (items.length === 0) {
      return res.json({ fixes: [] });
    }

    const defaultLanguage = project.defaultLanguage || 'en';
    const environment = ENVIRONMENTS.DEVELOPMENT;

    const fixes = [];
    const translationsToInsert = [];

    for (const item of items) {
      // Check if a translation already exists with this exact text in the default language
      const existingTranslation = await Translation.findOne({
        projectId,
        language: defaultLanguage,
        value: item.text,
        isArchived: false
      });

      if (existingTranslation) {
        const resolvedKey = `${existingTranslation.namespace}:${existingTranslation.key}`;
        item.status = 'resolved';
        item.resolvedKey = resolvedKey;
        item.resolvedAt = new Date();
        await item.save();

        fixes.push({
          _id: item._id,
          file: item.file,
          line: item.line,
          text: item.text,
          resolvedKey
        });
        continue;
      }

      const rawKey = item.suggestedKey || item.text.toLowerCase().replace(/[^a-z0-9]+/g, '_').substring(0, 50);
      const parts = rawKey.split(':');
      let namespace = 'common';
      let keyName = rawKey;
      
      if (parts.length > 1) {
        namespace = parts[0];
        keyName = parts.slice(1).join('_');
      }

      // Check if this precise key exists to avoid duplicate key errors, append short hash if needed
      let finalKey = keyName;
      let counter = 1;
      while (await Translation.exists({ projectId, namespace, key: finalKey })) {
        finalKey = `${keyName}_${counter}`;
        counter++;
      }

      const resolvedKey = `${namespace}:${finalKey}`;
      
      // Update HardcodedString
      item.status = 'resolved';
      item.resolvedKey = resolvedKey;
      item.resolvedAt = new Date();
      await item.save();

      // Prepare translation insertion
      translationsToInsert.push({
        projectId,
        language: defaultLanguage,
        namespace,
        key: finalKey,
        value: item.text,
        status: TRANSLATION_STATUS.AI_SUGGESTED,
        environment,
      });

      fixes.push({
        _id: item._id,
        text: item.text,
        file: item.file,
        line: item.line,
        resolvedKey
      });
    }

    // Insert new translations
    if (translationsToInsert.length > 0) {
      await Translation.insertMany(translationsToInsert);
    }

    res.json({ fixes });
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

/**
 * POST /api/v1/sdk/hardcoded-report
 * CLI Scanner: receives an array of detected hardcoded strings and upserts them.
 * Auth: API Key (x-api-key header)
 */
export const reportHardcodedStrings = async (req: ApiKeyRequest, res: Response) => {
  try {
    const projectId = req.apiKey!.projectId;
    const items: Array<{
      text: string;
      file: string;
      line: number;
      context: string;
      suggestedKey: string;
    }> = req.body.items || [];

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: 'items array is required' });
    }

    let upserted = 0;
    for (const item of items) {
      await HardcodedString.findOneAndUpdate(
        { projectId, file: item.file, line: item.line, text: item.text },
        {
          $set: {
            context:      item.context || '',
            suggestedKey: item.suggestedKey || '',
            status:       'detected',
            detectedAt:   new Date(),
          }
        },
        { upsert: true, new: true }
      );
      upserted++;
    }

    res.status(202).json({ message: 'Accepted', upserted });
  } catch (err: any) {
    logger.error('reportHardcodedStrings error:', err);
    res.status(500).json({ message: err.message });
  }
};

/**
 * GET /api/v1/sdk/hardcoded-report/fixes
 * CLI Scanner: gets all resolved strings that haven't been applied to the codebase yet.
 */
export const getHardcodedStringFixes = async (req: ApiKeyRequest, res: Response) => {
  try {
    const projectId = req.apiKey!.projectId;
    const items = await HardcodedString.find({ 
      projectId, 
      status: 'resolved' 
    }).lean();
    res.json(items);
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

/**
 * POST /api/v1/sdk/hardcoded-report/apply
 * CLI Scanner: marks strings as 'applied' once it rewrites the source code.
 */
export const applyHardcodedStringFixes = async (req: ApiKeyRequest, res: Response) => {
  try {
    const projectId = req.apiKey!.projectId;
    const { itemIds } = req.body as { itemIds: string[] };

    if (!Array.isArray(itemIds) || itemIds.length === 0) {
      return res.status(400).json({ message: 'itemIds array is required' });
    }

    const result = await HardcodedString.updateMany(
      { _id: { $in: itemIds }, projectId, status: 'resolved' },
      { $set: { status: 'applied' } }
    );

    res.json({ message: 'Applied', updatedCount: result.modifiedCount });
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

