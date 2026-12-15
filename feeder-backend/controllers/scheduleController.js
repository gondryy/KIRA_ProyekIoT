const prisma = require('../config/prisma');

const GRAMS_PER_OPEN = 50;
const MIN_PORTION_GRAMS = 50;
const MAX_PORTION_GRAMS = 3500;
const PORTION_STEP_GRAMS = 50;

exports.createSchedule = async (req, res) => {
  try {
    const actorId = req.user?.userId;
    const { feedingTime, portionGrams, portion, openCount, durationSeconds, isActive } = req.body;

    if (!actorId) {
      return res.status(401).json({ success: false, message: 'Unauthorized user' });
    }

    if (!feedingTime || typeof feedingTime !== 'string' || !feedingTime.trim()) {
      return res.status(400).json({ success: false, message: 'feedingTime wajib diisi' });
    }

    const rawGrams =
      portionGrams ??
      portion ??
      (openCount !== undefined
        ? Number(openCount) * GRAMS_PER_OPEN
        : durationSeconds !== undefined
        ? Number(durationSeconds) * GRAMS_PER_OPEN
        : MIN_PORTION_GRAMS);

    const parsedGrams = Number(rawGrams);

    if (
      !Number.isFinite(parsedGrams) ||
      parsedGrams < MIN_PORTION_GRAMS ||
      parsedGrams > MAX_PORTION_GRAMS ||
      parsedGrams % PORTION_STEP_GRAMS !== 0
    ) {
      return res.status(400).json({
        success: false,
        message: `Porsi harus kelipatan ${PORTION_STEP_GRAMS}g (${MIN_PORTION_GRAMS}g - ${MAX_PORTION_GRAMS}g)`
      });
    }

    const computedOpenCount = parsedGrams / GRAMS_PER_OPEN;

    const newSchedule = await prisma.schedule.create({
      data: {
        userId: actorId,
        feedingTime: feedingTime.trim(),
        durationSeconds: computedOpenCount,
        isActive: typeof isActive === 'boolean' ? isActive : true
      }
    });

    await prisma.scheduleAuditLog.create({
      data: {
        scheduleId: newSchedule.id,
        userId: actorId,
        action: 'CREATE',
        detail: `Tambah jadwal ${newSchedule.feedingTime} (${parsedGrams}g / ${computedOpenCount}x buka)`
      }
    });

    return res.status(201).json({
      success: true,
      message: 'Schedule created',
      data: { ...newSchedule, portionGrams: parsedGrams, openCount: computedOpenCount }
    });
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

    const formatted = schedules.map((item) => ({
      ...item,
      openCount: item.durationSeconds || 1,
      portionGrams: (item.durationSeconds || 1) * GRAMS_PER_OPEN
    }));

    return res.status(200).json({ success: true, data: formatted });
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

    const opens = existingSchedule.durationSeconds || 1;
    const grams = opens * GRAMS_PER_OPEN;

    await prisma.schedule.delete({
      where: { id }
    });

    await prisma.scheduleAuditLog.create({
      data: {
        scheduleId: id,
        userId: actorId,
        action: 'DELETE',
        detail: `Hapus jadwal ${existingSchedule.feedingTime} (${grams}g / ${opens}x buka)`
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

exports.getScheduleAuditLogs = async (req, res) => {
  try {
    const role = req.user?.role;
    const email = req.user?.email?.toLowerCase();

    if (role !== 'admin' && email !== 'kiraiot6@gmail.com') {
      return res.status(403).json({
        success: false,
        message: 'Akses ditolak: khusus admin',
      });
    }

    const logs = await prisma.scheduleAuditLog.findMany({
      orderBy: { createdAt: 'asc' },
      take: 100,
      include: {
        user: {
          select: { id: true, username: true, name: true, email: true },
        },
      },
    });

    return res.status(200).json({ success: true, data: logs });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};