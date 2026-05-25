/**
 * Database Cleanup Script
 * -----------------------
 * Drops all data collections EXCEPT users (so you stay logged in).
 * Collections cleared:
 *   - translations
 *   - projects
 *   - projectmembers
 *   - apikeys
 *   - auditlogs
 *   - invitations
 *   - missingtranslations
 *   - translationsnapshots
 *
 * Users are PRESERVED.
 *
 * Run: node scripts/clean-db.cjs
 */

const { MongoClient } = require('mongodb');

const MONGODB_URI = 'mongodb+srv://saqebk619_db_user:zcxsduYbJHxuAuur@clusterlocale.nufoweq.mongodb.net/translation-platform?retryWrites=true&w=majority';

const COLLECTIONS_TO_CLEAR = [
  'translations',
  'projects',
  'projectmembers',
  'apikeys',
  'auditlogs',
  'invitations',
  'missingtranslations',
  'translationsnapshots',
];

async function cleanDatabase() {
  const client = new MongoClient(MONGODB_URI);

  try {
    console.log('🔌 Connecting to MongoDB Atlas...');
    await client.connect();
    const db = client.db('translation-platform');

    console.log('✅ Connected!\n');

    // List what currently exists
    const existingCollections = await db.listCollections().toArray();
    const existingNames = existingCollections.map(c => c.name);
    console.log(`📦 Collections in DB: ${existingNames.join(', ')}\n`);

    let totalDeleted = 0;

    for (const collectionName of COLLECTIONS_TO_CLEAR) {
      if (existingNames.includes(collectionName)) {
        const result = await db.collection(collectionName).deleteMany({});
        console.log(`🗑️  Cleared "${collectionName}": ${result.deletedCount} documents deleted`);
        totalDeleted += result.deletedCount;
      } else {
        console.log(`⏭️  Skipped "${collectionName}": collection does not exist`);
      }
    }

    // Verify users are intact
    const userCount = await db.collection('users').countDocuments();
    console.log(`\n👤 Users preserved: ${userCount} user(s) still in database`);
    console.log(`\n✨ Done! Total documents cleared: ${totalDeleted}`);
  } catch (err) {
    console.error('❌ Error:', err);
    process.exit(1);
  } finally {
    await client.close();
    console.log('🔌 Connection closed.');
  }
}

cleanDatabase();
