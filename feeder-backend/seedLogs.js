const prisma = require('./config/prisma');

async function main() {
  const now = new Date();
  const dummyEvents = [];

  // Helper membuat timestamp mundur beberapa hari & jam tertentu
  const makeDate = (daysAgo, hour, minute) => {
    const d = new Date(now);
    d.setDate(d.getDate() - daysAgo);
    d.setHours(hour, minute, 0, 0);
    return d;
  };

  // 1. Data HARI INI (3 riwayat agar langsung muncul di kartu RIWAYAT)
  dummyEvents.push(
    { logType: 'FEEDING_EVENT', triggerSource: 'Sesi 1', durationSeconds: 10, createdAt: makeDate(0, 6, 32) },
    { logType: 'FEEDING_EVENT', triggerSource: 'Manual', durationSeconds: 8, createdAt: makeDate(0, 9, 15) },
    { logType: 'FEEDING_EVENT', triggerSource: 'Sesi 2', durationSeconds: 10, createdAt: makeDate(0, 11, 35) }
  );

  // 2. Data 2 - 7 HARI TERAKHIR (untuk tes filter 7 hari)
  for (let day = 1; day <= 6; day++) {
    dummyEvents.push(
      { logType: 'FEEDING_EVENT', triggerSource: 'Sesi 1', durationSeconds: 10, createdAt: makeDate(day, 6, 30) },
      { logType: 'FEEDING_EVENT', triggerSource: 'Sesi 2', durationSeconds: 10, createdAt: makeDate(day, 11, 35) },
      { logType: 'FEEDING_EVENT', triggerSource: day % 2 === 0 ? 'Manual' : 'Sesi 3', durationSeconds: 12, createdAt: makeDate(day, 16, 30) }
    );
  }

  // 3. Data 8 - 30 HARI TERAKHIR (untuk tes filter 1 bulan)
  for (let day = 7; day <= 29; day += 2) {
    dummyEvents.push(
      { logType: 'FEEDING_EVENT', triggerSource: 'Sesi 1', durationSeconds: 10, createdAt: makeDate(day, 6, 30) },
      { logType: 'FEEDING_EVENT', triggerSource: 'Sesi 3', durationSeconds: 10, createdAt: makeDate(day, 16, 30) }
    );
  }

  await prisma.log.createMany({
    data: dummyEvents,
  });

  console.log(`✅ Berhasil menambahkan ${dummyEvents.length} data dummy riwayat pakan ke PostgreSQL!`);
}

main()
  .catch((e) => {
    console.error('❌ Gagal mengisi data dummy:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });