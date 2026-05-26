import express from 'express';
import { fetchTranslations, reportMissingKeys, getProjectConfig } from '../controllers/sdkController.js';
import { reportHardcodedStrings } from '../controllers/projectController.js';

const router = express.Router();

router.get('/translations', fetchTranslations);
router.get('/config', getProjectConfig);
router.post('/missing-report', reportMissingKeys);
router.post('/hardcoded-report', reportHardcodedStrings);

export default router;
