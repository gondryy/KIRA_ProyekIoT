const express = require('express');
const router = express.Router();
const scheduleController = require('../controllers/scheduleController');
const auth = require('../middleware/auth'); // sesuaikan nama file di folder middleware/

router.post('/', auth, scheduleController.createSchedule);
router.get('/', scheduleController.getSchedules);
router.delete('/:id', auth, scheduleController.deleteSchedule);

module.exports = router;