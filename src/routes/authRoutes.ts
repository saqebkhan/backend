import express from 'express';
import { registerUser, loginUser, verifyEmail, forgotPassword, resetPassword, onboardCompany } from '../controllers/authController.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

router.post('/register', registerUser);
router.post('/login', loginUser);
router.get('/verify-email', verifyEmail);
router.post('/forgot-password', forgotPassword);
router.post('/reset-password', resetPassword);

// Get current profile
router.get('/me', protect, (req: any, res) => {
  res.json({
    _id: req.user._id,
    email: req.user.email,
    username: req.user.username,
    role: req.user.role,
    companyName: req.user.companyName || '',
    companyLogo: req.user.companyLogo || '',
    companyTeamSize: req.user.companyTeamSize || '',
    hasOnboarded: req.user.hasOnboarded || false,
  });
});

// Update company onboarding information
router.post('/onboard', protect, onboardCompany);

export default router;
