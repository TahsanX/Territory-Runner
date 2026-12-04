const express = require('express');
const authController = require('../controllers/authController');
const passwordController = require('../controllers/passwordController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

// Login and OAuth are handled by Supabase in the browser; the session endpoint
// exchanges the result for httpOnly cookies. Signup runs server-side so the
// confirmation mail is sent through Resend.
router.post('/signup', authController.signUp);
router.get('/config', authController.getPublicConfig);
router.post('/session', authController.createSession);
router.post('/logout', authController.destroySession);

// Password reset (Resend-powered)
router.post('/forgot-password', passwordController.forgotPassword);
router.post('/reset-password', passwordController.resetPassword);
router.get('/verify-reset-token', passwordController.verifyResetToken);

router.get('/profile', requireAuth, authController.getUserProfile);
router.patch('/profile', requireAuth, authController.updateProfile);
router.get('/avatar-signature', requireAuth, authController.getAvatarSignature);
router.delete('/account', requireAuth, authController.deleteAccount);

module.exports = router;
