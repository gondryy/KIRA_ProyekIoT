import { useState, useEffect } from 'react';

export default function Dashboard({ username = "MbahnyaDarus67", onLogout }) {
  // 1. Array Jadwal Pemberian Pakan (Format 24 jam HH:MM)
  const feedingSchedules = ["07:00", "12:00", "16:30", "20:00"];

  // State untuk menyimpan sisa waktu countdown (Jam, Menit, Detik)
  const [timeLeft, setTimeLeft] = useState({ hours: '00', minutes: '00', seconds: '00' });

  // 2. Logika Menghitung Countdown ke Jadwal Terdekat
  useEffect(() => {
    const calculateCountdown = () => {
      const now = new Date();

      // Cari jadwal terdekat berikutnya hari ini
      let nextTarget = null;

      for (let timeStr of feedingSchedules) {
        const [hours, minutes] = timeStr.split(':').map(Number);
        const scheduleDate = new Date();
        scheduleDate.setHours(hours, minutes, 0, 0);

        if (scheduleDate > now) {
          nextTarget = scheduleDate;
          break;
        }
      }

      // Jika semua jadwal hari ini sudah lewat, ambil jadwal pertama besok hari
      if (!nextTarget) {
        const [hours, minutes] = feedingSchedules[0].split(':').map(Number);
        nextTarget = new Date();
        nextTarget.setDate(nextTarget.getDate() + 1);
        nextTarget.setHours(hours, minutes, 0, 0);
      }

      // Hitung selisih waktu dalam detik
      const diffInSeconds = Math.max(0, Math.floor((nextTarget - now) / 1000));

      const h = String(Math.floor(diffInSeconds / 3600)).padStart(2, '0');
      const m = String(Math.floor((diffInSeconds % 3600) / 60)).padStart(2, '0');
      const s = String(diffInSeconds % 60).padStart(2, '0');

      setTimeLeft({ hours: h, minutes: m, seconds: s });
    };

    // Jalankan pertama kali & set interval per 1 detik
    calculateCountdown();
    const timer = setInterval(calculateCountdown, 1000);

    return () => clearInterval(timer);
  }, []);

  return (
    <div className="min-h-screen bg-checkerboard font-saeda flex flex-col items-center">
      
      {/* 1. Header / Navbar Atas */}
      <header className="w-full bg-[#1E5C2B] text-white px-6 py-3 flex justify-between items-center shadow-md">
        <div className="flex items-center gap-2">
          {/* Icon Ayam / Pet */}
          <span className="text-xl">🐔</span>
          <h1 className="text-lg md:text-xl font-bold tracking-wide">
            Welcome, {username}!
          </h1>
        </div>

        <div className="flex items-center gap-4 text-sm font-semibold">
          <button className="hover:opacity-80 transition text-lg">🔔</button>
          <button 
            onClick={onLogout}
            className="flex items-center gap-1.5 hover:underline transition"
          >
            <span>➔]</span> Log Out
          </button>
        </div>
      </header>

      {/* Container Utama Konten */}
      <main className="w-full max-w-4xl px-4 py-8 flex flex-col gap-6">
        
        {/* 2. Kartu Utama: NEXT FEEDING & Countdown */}
        <div className="bg-[#FFF8E7] rounded-3xl p-6 md:p-8 text-center shadow-lg">
          <h2 className="text-2xl md:text-3xl font-extrabold text-[#3B1E13] tracking-wider mb-2">
            NEXT FEEDING:
          </h2>
          <div className="text-6xl md:text-8xl font-black text-[#1E822F] tracking-tight">
            {timeLeft.hours}:{timeLeft.minutes}:{timeLeft.seconds}
          </div>
        </div>

        {/* 3. Baris 3 Kartu Menu (Food Capacity, Camera, Schedule) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-6">
          
          {/* Kartu 1: FOOD CAPACITY */}
          <div className="bg-[#F3A831] rounded-3xl p-6 h-56 md:h-64 flex flex-col shadow-md">
            <h3 className="text-xl font-extrabold text-[#3B1E13] text-center leading-tight">
              FOOD<br />CAPACITY
            </h3>
            {/* Ruang isi komponen/konten kapasitas */}
          </div>

          {/* Kartu 2: CAMERA */}
          <div className="bg-[#FFF8E7] rounded-3xl p-6 h-56 md:h-64 flex flex-col shadow-md">
            <h3 className="text-xl font-extrabold text-[#B75109] text-center">
              CAMERA
            </h3>
            {/* Ruang isi streaming kamera */}
          </div>

          {/* Kartu 3: SCHEDULE */}
          <div className="bg-[#78B159] rounded-3xl p-6 h-56 md:h-64 flex flex-col shadow-md">
            <h3 className="text-xl font-extrabold text-white text-center mb-4">
              SCHEDULE
            </h3>
            {/* Menampilkan daftar jadwal terhubung */}
            <div className="flex flex-col gap-2 text-center text-white/90 font-bold text-sm">
              {feedingSchedules.map((time, idx) => (
                <div key={idx} className="bg-black/10 py-1.5 rounded-lg">
                  ⏰ Jam: {time} WIB
                </div>
              ))}
            </div>
          </div>

        </div>

      </main>
    </div>
  );
}