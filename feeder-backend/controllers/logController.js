const prisma = require('../config/prisma');

exports.createTelemetryLog = async (req, res) => {
  try {
    const { distanceCm, remainingPct } = req.body;
    const pct = remainingPct !== undefined && remainingPct !== null ? Number(remainingPct) : null;
    const dist = distanceCm !== undefined && distanceCm !== null ? Number(distanceCm) : null;

    if (pct !== null && (Number.isNaN(pct) || pct < 0 || pct > 100)) {
      return res.status(400).json({ success: false, error: 'remainingPct must be between 0 and 100' });
    }
    if (dist !== null && (Number.isNaN(dist) || dist < 0 || dist > 500)) {
      return res.status(400).json({ success: false, error: 'Invalid distanceCm value' });
    }

    const newLog = await prisma.log.create({
      data: {
        logType: 'TELEMETRY',
        distanceCm: dist,
        remainingPct: pct,
      },
    });

    res.status(201).json({ success: true, message: 'Telemetry logged', data: newLog });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.createFeedingLog = async (req, res) => {
  try {
    const { triggerSource, durationSeconds } = req.body;
    const duration = durationSeconds !== undefined && durationSeconds !== null ? Number(durationSeconds) : null;

    if (duration !== null && (Number.isNaN(duration) || duration <= 0 || duration > 300)) {
      return res.status(400).json({ success: false, error: 'durationSeconds must be between 1 and 300' });
    }

    const cleanSource =
      typeof triggerSource === 'string' && triggerSource.trim().length > 0
        ? triggerSource.trim().slice(0, 50)
        : 'AUTO';

    const newLog = await prisma.log.create({
      data: {
        logType: 'FEEDING_EVENT',
        triggerSource: cleanSource,
        durationSeconds: duration,
      },
    });

    res.status(201).json({ success: true, message: 'Feeding event logged', data: newLog });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.getLogs = async (req, res) => {
  try {
    const { type, limit = 20 } = req.query;
    const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 200);

    const logs = await prisma.log.findMany({
      where: type ? { logType: type } : {},
      orderBy: { createdAt: 'desc' },
      take: parsedLimit,
    });

    res.status(200).json({ success: true, count: logs.length, data: logs });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};