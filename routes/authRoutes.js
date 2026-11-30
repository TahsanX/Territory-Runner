const express = require('express');
const authController = require('../controllers/authController');
const passwordController = require('../controllers/passwordController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

// Registration, login and OAuth are handled by Supabase in the browser.
// These endpoints exchange the resulting session for httpOnly cookies.
router.get('/config', authController.getPublicConfig);
router.post('/session', authController.createSession);
router.post('/logout', authController.destroySession);

// Password reset (Resend-powered)
router.post('/forgot-password', passwordController.forgotPassword);
router.post('/reset-password', passwordController.resetPassword);
router.get('/verify-reset-token', passwordController.verifyResetToken);

router.get('/profile', requireAuth, authController.getUserProfile);
router.patch('/profile', requireAuth, authController.updateProfile);

module.exports = router;
