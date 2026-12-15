const express = require('express');
const router = express.Router();
const scheduleController = require('../controllers/scheduleController');
const auth = require('../middleware/auth');

router.post('/', auth, scheduleController.createSchedule);
router.get('/', scheduleController.getSchedules);
router.get('/audit-logs', auth, scheduleController.getScheduleAuditLogs);
router.delete('/:id', auth, scheduleController.deleteSchedule);

module.exports = router;