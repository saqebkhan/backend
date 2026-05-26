import express from 'express';
import { fetchTranslations, reportMissingKeys, getProjectConfig } from '../controllers/sdkController.js';
import { reportHardcodedStrings, getHardcodedStringFixes, applyHardcodedStringFixes, autoFixHardcodedStrings, getDetectedHardcodedStrings } from '../controllers/projectController.js';

const router = express.Router();

router.get('/translations', fetchTranslations);
router.get('/config', getProjectConfig);
router.post('/missing-report', reportMissingKeys);
router.post('/hardcoded-report', reportHardcodedStrings);
router.get('/hardcoded-report/fixes', getHardcodedStringFixes);
router.get('/hardcoded-report/detected', getDetectedHardcodedStrings);
router.post('/hardcoded-report/apply', applyHardcodedStringFixes);
router.post('/hardcoded-report/auto-fix', autoFixHardcodedStrings);

export default router;
