// src/controllers/fuzzyController.js
const prisma = require('../config/prisma');
const {
  GRAMS_PER_OPEN,
  applyEma,
  evaluateRestockUrgency,
} = require('../services/fuzzyRestockService');

exports.getRestockStatus = async (req, res) => {
  try {
    // Optional query override for testing S1-S6 in Postman:
    // GET /api/fuzzy/restock-status?rawPct=30&dailyScheduledGrams=648
    if (req.query.rawPct !== undefined && req.query.dailyScheduledGrams !== undefined) {
      const testPct = Number(req.query.rawPct);
      const testGrams = Number(req.query.dailyScheduledGrams);
      const result = evaluateRestockUrgency(testPct, testPct, testGrams);
      return res.status(200).json({ success: true, mode: 'simulation', data: result });
    }

    // 1. Fetch last 50 TELEMETRY logs for EMA smoothing
    const telemetryLogs = await prisma.log.findMany({
      where: {
        logType: 'TELEMETRY',
        remainingPct: { not: null },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { remainingPct: true, createdAt: true },
    });

    if (telemetryLogs.length === 0) {
      return res.status(200).json({
        success: true,
        data: null,
        message: 'Belum ada data telemetri sensor',
      });
    }

    const latestRawPct = telemetryLogs[0].remainingPct;
    const chronologicalPcts = telemetryLogs.map((l) => l.remainingPct).reverse();
    const smoothedPct = applyEma(chronologicalPcts);

    // 2. Sum active daily schedules (durationSeconds stores openCount; 1 open = 50g)
    const activeSchedules = await prisma.schedule.findMany({
      where: { isActive: true },
      select: { durationSeconds: true },
    });

    const dailyScheduledGrams = activeSchedules.reduce(
      (sum, sch) => sum + (Number(sch.durationSeconds) || 0) * GRAMS_PER_OPEN,
      0
    );

    // 3. Run Mamdani FIS
    const result = evaluateRestockUrgency(latestRawPct, smoothedPct, dailyScheduledGrams);

    res.status(200).json({
      success: true,
      mode: 'live',
      data: {
        ...result,
        lastUpdated: telemetryLogs[0].createdAt,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};