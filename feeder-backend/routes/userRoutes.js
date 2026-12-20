const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const userController = require('../controllers/userController');
const auth = require('../middleware/auth');

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 menit
  max: 5, // maksimal 5 percobaan per 15 menit
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Terlalu banyak percobaan login. Coba lagi dalam 15 menit.'
  }
});

router.post('/register', userController.register);
router.post('/login', loginLimiter, userController.login);
router.put('/change-password', auth, userController.changePassword);

module.exports = router;

const resetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Terlalu banyak permintaan reset. Coba lagi dalam 15 menit.'
  }
});

router.post('/forgot-password', resetLimiter, userController.forgotPassword);
router.post('/reset-password', resetLimiter, userController.resetPassword);