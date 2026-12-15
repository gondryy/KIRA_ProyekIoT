const prisma = require('../config/prisma');

exports.createSchedule = async (req, res) => {
  try {
    const actorId = req.user?.userId;
    const { feedingTime, durationSeconds, isActive } = req.body;

    if (!actorId) {
      return res.status(401).json({ success: false, message: 'Unauthorized user' });
    }

    if (!feedingTime || typeof feedingTime !== 'string') {
      return res.status(400).json({ success: false, message: 'feedingTime wajib diisi' });
    }

    const parsedDuration = durationSeconds !== undefined ? parseInt(durationSeconds, 10) : 10;
    if (Number.isNaN(parsedDuration) || parsedDuration <= 0 || parsedDuration > 3600) {
      return res.status(400).json({
        success: false,
        message: 'durationSeconds harus angka positif (1 - 3600 detik)'
      });
    }

    const newSchedule = await prisma.schedule.create({
      data: {
        userId: actorId,
        feedingTime: feedingTime.trim(),
        durationSeconds: parsedDuration,
        isActive: typeof isActive === 'boolean' ? isActive : true
      }
    });

    await prisma.scheduleAuditLog.create({
      data: {
        scheduleId: newSchedule.id,
        userId: actorId,
        action: 'CREATE',
        detail: `Tambah jadwal ${newSchedule.feedingTime} (${parsedDuration}s)`
      }
    });

    return res.status(201).json({ success: true, message: 'Schedule created', data: newSchedule });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

exports.getSchedules = async (req, res) => {
  try {
    const schedules = await prisma.schedule.findMany({
      where: { isActive: true },
      orderBy: { feedingTime: 'asc' }
    });

    return res.status(200).json({ success: true, data: schedules });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

exports.deleteSchedule = async (req, res) => {
  try {
    const actorId = req.user?.userId;
    const { id } = req.params;

    if (!actorId) {
      return res.status(401).json({ success: false, message: 'Unauthorized user' });
    }

    const existingSchedule = await prisma.schedule.findUnique({
      where: { id }
    });

    if (!existingSchedule) {
      return res.status(404).json({ success: false, message: 'Schedule not found' });
    }

    await prisma.schedule.delete({
      where: { id }
    });

    await prisma.scheduleAuditLog.create({
      data: {
        scheduleId: id,
        userId: actorId,
        action: 'DELETE',
        detail: `Hapus jadwal ${existingSchedule.feedingTime} (${existingSchedule.durationSeconds}s)`
      }
    });

    return res.status(200).json({ success: true, message: 'Schedule deleted' });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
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

    return res.status(200).json({ success: true, data: logs });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};