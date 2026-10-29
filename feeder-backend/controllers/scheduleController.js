const prisma = require('../config/prisma');

exports.createSchedule = async (req, res) => {
  try {
    const { userId, feedingTime, durationSeconds } = req.body;

    const newSchedule = await prisma.schedule.create({
      data: {
        userId,
        feedingTime,
        durationSeconds: durationSeconds ? parseInt(durationSeconds) : 10
      }
    });

    res.status(201).json({ success: true, message: 'Schedule created', data: newSchedule });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.getSchedules = async (req, res) => {
  try {
    const schedules = await prisma.schedule.findMany({
      where: { isActive: true },
      orderBy: { feedingTime: 'asc' }
    });

    res.status(200).json({ success: true, data: schedules });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.deleteSchedule = async (req, res) => {
  try {
    const { id } = req.params;

    await prisma.schedule.delete({
      where: { id }
    });

    res.status(200).json({ success: true, message: 'Schedule deleted' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};