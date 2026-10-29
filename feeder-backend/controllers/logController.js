const prisma = require('../config/prisma');

exports.createTelemetryLog = async (req, res) => {
  try {
    const { distanceCm, remainingPct } = req.body;

    const newLog = await prisma.log.create({
      data: {
        logType: 'TELEMETRY',
        distanceCm: distanceCm ? parseFloat(distanceCm) : null,
        remainingPct: remainingPct ? parseFloat(remainingPct) : null
      }
    });

    res.status(201).json({ success: true, message: 'Telemetry logged', data: newLog });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.createFeedingLog = async (req, res) => {
  try {
    const { triggerSource, durationSeconds } = req.body;

    const newLog = await prisma.log.create({
      data: {
        logType: 'FEEDING_EVENT',
        triggerSource,
        durationSeconds: durationSeconds ? parseFloat(durationSeconds) : null
      }
    });

    res.status(201).json({ success: true, message: 'Feeding event logged', data: newLog });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.getLogs = async (req, res) => {
  try {
    const { type, limit = 20 } = req.query;

    const logs = await prisma.log.findMany({
      where: type ? { logType: type } : {},
      orderBy: { createdAt: 'desc' },
      take: parseInt(limit)
    });

    res.status(200).json({ success: true, count: logs.length, data: logs });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};