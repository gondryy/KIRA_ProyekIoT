const prisma = require('../config/prisma');

exports.createSchedule = async (req, res) => {
  try {
    const actorId = req.user?.userId || req.body.userId;
    const { feedingTime, durationSeconds } = req.body;

    if (!actorId) {
      return res.status(401).json({ success: false, message: 'Unauthorized user' });
    }

    const parsedDuration = durationSeconds ? parseInt(durationSeconds, 10) : 10;

    const newSchedule = await prisma.schedule.create({
      data: {
        userId: actorId,
        feedingTime,
        durationSeconds: parsedDuration
      }
    });

    await prisma.scheduleAuditLog.create({
      data: {
        scheduleId: newSchedule.id,
        userId: actorId,
        action: 'CREATE',
        detail: `Tambah jadwal ${feedingTime} (${parsedDuration}s)`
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
    const actorId = req.user?.userId;
    const { id } = req.params;

    const existingSchedule = await prisma.schedule.findUnique({
      where: { id }
    });

    if (!existingSchedule) {
      return res.status(404).json({ success: false, message: 'Schedule not found' });
    }

    await prisma.schedule.delete({
      where: { id }
    });

    if (actorId) {
      await prisma.scheduleAuditLog.create({
        data: {
          scheduleId: id,
          userId: actorId,
          action: 'DELETE',
          detail: `Hapus jadwal ${existingSchedule.feedingTime}`
        }
      });
    }

    res.status(200).json({ success: true, message: 'Schedule deleted' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.getScheduleAuditLogs = async (req, res) => {
  try {
    const logs = await prisma.scheduleAuditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        user: {
          select: { id: true, username: true, name: true }
        }
      }
    });

    res.status(200).json({ success: true, data: logs });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};