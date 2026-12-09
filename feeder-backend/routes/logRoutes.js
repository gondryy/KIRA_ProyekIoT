const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const logController = require('../controllers/logController');

function verifyDeviceKey(req, res, next) {
  const configuredKey = process.env.DEVICE_API_KEY;
  if (!configuredKey) {
    return res.status(503).json({ success: false, message: 'Device key not configured' });
  }

  const providedKey = req.header('x-device-key') || '';
  const a = Buffer.from(providedKey);
  const b = Buffer.from(configuredKey);

  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ success: false, message: 'Unauthorized device' });
  }

  next();
}

router.post('/telemetry', verifyDeviceKey, logController.createTelemetryLog);
router.post('/feeding-event', verifyDeviceKey, logController.createFeedingLog);
router.get('/', logController.getLogs);

module.exports = router;