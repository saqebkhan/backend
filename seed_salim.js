import mongoose from 'mongoose';
import User from './src/models/User.ts';
import Project from './src/models/Project.ts';
import ProjectMember from './src/models/ProjectMember.ts';
import Translation from './src/models/Translation.ts';
import AuditLog from './src/models/AuditLog.ts';
import dotenv from 'dotenv';
import { SYSTEM_ROLES, ROLES, TRANSLATION_STATUS, ENVIRONMENTS, AUDIT_CATEGORIES, AUDIT_SEVERITY, AUDIT_TYPES } from './src/constants/index.ts';

dotenv.config();

async function seed() {
  const MONGODB_URI = process.env.MONGODB_URI;
  console.log('Connecting to database:', MONGODB_URI.split('@')[1] || MONGODB_URI);
  
  await mongoose.connect(MONGODB_URI);
  console.log('Connected to MongoDB.');

  // 1. Create User
  console.log('Creating User salimkureshi...');
  // Delete existing if any
  await User.deleteMany({ username: 'salimkureshi' });
  
  const user = new User({
    email: 'salimkureshi@locale.flow',
    username: 'salimkureshi',
    password: 'salimkureshi', // Pre-save hook hashes it automatically
    role: SYSTEM_ROLES.ADMIN,
    isVerified: true
  });
  
  await user.save();
  console.log('Created user with hashed password:', user.username);

  // 2. Create Project
  console.log('Creating Project LocaleFlow Enterprise...');
  const project = new Project({
    name: 'LocaleFlow Enterprise',
    description: 'Translations for our startup core services and mobile client apps',
    defaultLanguage: 'en',
    languages: ['en', 'es', 'fr', 'de'],
    environments: ['DEVELOPMENT', 'STAGING', 'PRODUCTION'],
    restrictedEnvironments: ['PRODUCTION'],
    owner: user._id
  });
  await project.save();
  console.log('Created Project:', project.name);

  // 3. Create ProjectMember
  const member = new ProjectMember({
    projectId: project._id,
    userId: user._id,
    role: ROLES.OWNER
  });
  await member.save();
  console.log('Registered ProjectMember as OWNER.');

  // 4. Seed Translations
  console.log('Seeding translations...');
  const sampleKeys = [
    {
      key: 'auth.login.title',
      translations: {
        en: 'Welcome Back',
        es: 'Bienvenido de nuevo',
        fr: 'Bon retour',
        de: 'Willkommen zurück'
      }
    },
    {
      key: 'common.actions.save',
      translations: {
        en: 'Save Changes',
        es: 'Guardar cambios',
        fr: 'Enregistrer',
        de: 'Änderungen speichern'
      }
    },
    {
      key: 'dashboard.title',
      translations: {
        en: 'Dashboard',
        es: 'Tablero',
        fr: 'Tableau de bord',
        de: 'Übersicht'
      }
    },
    {
      key: 'project.settings',
      translations: {
        en: 'Settings',
        es: 'Ajustes',
        fr: 'Paramètres',
        de: 'Einstellungen'
      }
    },
    {
      key: 'billing.card.title',
      translations: {
        en: 'Upgrade to Pro',
        es: 'Actualizar a Pro',
        fr: 'Passer à la version Pro',
        de: 'Upgrade auf Pro'
      }
    }
  ];

  for (const item of sampleKeys) {
    for (const [lang, val] of Object.entries(item.translations)) {
      // Seed for DEVELOPMENT
      const tDev = new Translation({
        projectId: project._id,
        language: lang,
        namespace: 'common',
        key: item.key,
        value: val,
        environment: 'DEVELOPMENT',
        status: TRANSLATION_STATUS.APPROVED,
        createdBy: user._id,
        updatedBy: user._id
      });
      await tDev.save();

      // Seed for STAGING
      const tStaging = new Translation({
        projectId: project._id,
        language: lang,
        namespace: 'common',
        key: item.key,
        value: val,
        environment: 'STAGING',
        status: TRANSLATION_STATUS.APPROVED,
        createdBy: user._id,
        updatedBy: user._id
      });
      await tStaging.save();

      // Seed for PRODUCTION (Pending moderation/approval)
      const tProd = new Translation({
        projectId: project._id,
        language: lang,
        namespace: 'common',
        key: item.key,
        value: val,
        environment: 'PRODUCTION',
        status: TRANSLATION_STATUS.APPROVED,
        createdBy: user._id,
        updatedBy: user._id
      });
      await tProd.save();
    }
  }
  console.log('Translations seeded successfully.');

  // 5. Seed Audit Logs
  console.log('Seeding Audit Logs...');
  const logs = [
    {
      type: AUDIT_TYPES.AUTH_REGISTER,
      category: AUDIT_CATEGORIES.AUTH,
      severity: AUDIT_SEVERITY.INFO,
      message: 'New user registered: salimkureshi',
      metadata: { username: 'salimkureshi', email: 'salimkureshi@locale.flow' }
    },
    {
      type: AUDIT_TYPES.ENV_CREATE,
      category: AUDIT_CATEGORIES.PROJECT,
      severity: AUDIT_SEVERITY.INFO,
      message: 'Created environment: PRODUCTION',
      metadata: { environment: 'PRODUCTION' }
    },
    {
      type: AUDIT_TYPES.LANGUAGE_ADD,
      category: AUDIT_CATEGORIES.PROJECT,
      severity: AUDIT_SEVERITY.INFO,
      message: 'Added languages: es, fr, de',
      metadata: { languages: ['es', 'fr', 'de'] }
    },
    {
      type: AUDIT_TYPES.TRANSLATION_CREATE,
      category: AUDIT_CATEGORIES.TRANSLATION,
      severity: AUDIT_SEVERITY.INFO,
      message: 'Created key: billing.card.title',
      metadata: { key: 'billing.card.title', environment: 'DEVELOPMENT' }
    }
  ];

  for (const log of logs) {
    const entry = new AuditLog({
      projectId: project._id,
      userId: user._id,
      type: log.type,
      category: log.category,
      severity: log.severity,
      message: log.message,
      metadata: log.metadata
    });
    await entry.save();
  }
  console.log('Audit logs seeded successfully.');

  console.log('\nSeeding completed successfully!');
  console.log('----------------------------------------------------');
  console.log(`Username: salimkureshi`);
  console.log(`Password: salimkureshi`);
  console.log(`Email: salimkureshi@locale.flow`);
  console.log(`Project Name: LocaleFlow Enterprise`);
  console.log('----------------------------------------------------');
  
  process.exit(0);
}

seed().catch(err => {
  console.error('Error during seeding:', err);
  process.exit(1);
});
