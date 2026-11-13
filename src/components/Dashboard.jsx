import { useState, useEffect } from 'react';

// Helper format tanggal DD-MM-YYYY
const formatDateDDMMYYYY = (dateObj = new Date()) => {
  const day = String(dateObj.getDate()).padStart(2, '0');
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const year = dateObj.getFullYear();
  return `${day}-${month}-${year}`;
};

export default function Dashboard({ username = "MbahnyaDarus67", onLogout }) {
  // 1. State Utama Jadwal Pakan (Default 4 Sesi)
  const [schedules, setSchedules] = useState([
    { id: 1, name: "Sesi 1", time: "05:00", portion: 50, icon: "☀️", color: "bg-[#8CB253]" },
    { id: 2, name: "Sesi 2", time: "11:00", portion: 40, icon: "🌤️", color: "bg-[#E68128]" },
    { id: 3, name: "Sesi 3", time: "16:30", portion: 45, icon: "🌅", color: "bg-[#F3A831]" },
    { id: 4, name: "Sesi 4", time: "20:00", portion: 60, icon: "🌙", color: "bg-[#4A7C59]" },
  ]);

  // 2. State Kapasitas Pakan (Data dari Sensor VL53L0X)
  const [foodCapacity, setFoodCapacity] = useState({
    percentage: 80,
    grams: 500,
  });

  // 3. State Tanggal Aktif & Riwayat Pemberian Pakan Harian (Reset setiap 24 jam / pergantian hari)
  const [currentDate, setCurrentDate] = useState(() => formatDateDDMMYYYY());

  const [feedingLogs, setFeedingLogs] = useState(() => {
    const today = formatDateDDMMYYYY();
    const savedDate = localStorage.getItem('kira_log_date');
    const savedLogs = localStorage.getItem('kira_feeding_logs');

    if (savedDate === today && savedLogs) {
      return JSON.parse(savedLogs);
    }

    return [
      { id: 1, label: "Sesi 1", time: "05:00", trigger: "Otomatis", portion: 50 },
      { id: 2, label: "Manual", time: "08:45", trigger: "Manual", portion: 53 },
      { id: 3, label: "Sesi 2", time: "11:00", trigger: "Otomatis", portion: 40 },
      { id: 4, label: "Sesi 3", time: "16:30", trigger: "Otomatis", portion: 60 },
    ];
  });

  // Simpan riwayat & tanggal aktif ke localStorage
  useEffect(() => {
    localStorage.setItem('kira_log_date', currentDate);
    localStorage.setItem('kira_feeding_logs', JSON.stringify(feedingLogs));
  }, [currentDate, feedingLogs]);

  // Cek pergantian hari setiap detik untuk reset log otomatis pada pukul 00:00
  useEffect(() => {
    const dayWatcher = setInterval(() => {
      const todayStr = formatDateDDMMYYYY(new Date());
      if (todayStr !== currentDate) {
        setCurrentDate(todayStr);
        setFeedingLogs([]);
      }
    }, 1000);

    return () => clearInterval(dayWatcher);
  }, [currentDate]);

  // Hitung total gram pakan yang tercurah hari ini
  const totalFeedToday = feedingLogs.reduce((total, log) => total + log.portion, 0);

  // Option list untuk Jam (00-23) dan Menit (00-59)
  const hoursList = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
  const minutesList = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

  // State Modal Popup Schedule & Logout
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false);
  const [tempSchedules, setTempSchedules] = useState([]);
  const [isEqualPortions, setIsEqualPortions] = useState(false);

  // State Countdown
  const [timeLeft, setTimeLeft] = useState({ hours: '00', minutes: '00', seconds: '00' });

  // 4. Logika Menghitung Countdown ke Jadwal Terdekat
  useEffect(() => {
    const calculateCountdown = () => {
      const now = new Date();
      const sortedSchedules = [...schedules].sort((a, b) => a.time.localeCompare(b.time));

      let nextTarget = null;

      for (let item of sortedSchedules) {
        const [hours, minutes] = item.time.split(':').map(Number);
        const scheduleDate = new Date();
        scheduleDate.setHours(hours, minutes, 0, 0);

        if (scheduleDate > now) {
          nextTarget = scheduleDate;
          break;
        }
      }

      if (!nextTarget && sortedSchedules.length > 0) {
        const [hours, minutes] = sortedSchedules[0].time.split(':').map(Number);
        nextTarget = new Date();
        nextTarget.setDate(nextTarget.getDate() + 1);
        nextTarget.setHours(hours, minutes, 0, 0);
      }

      if (!nextTarget) return;

      const diffInSeconds = Math.max(0, Math.floor((nextTarget - now) / 1000));

      const h = String(Math.floor(diffInSeconds / 3600)).padStart(2, '0');
      const m = String(Math.floor((diffInSeconds % 3600) / 60)).padStart(2, '0');
      const s = String(diffInSeconds % 60).padStart(2, '0');

      setTimeLeft({ hours: h, minutes: m, seconds: s });
    };

    calculateCountdown();
    const timer = setInterval(calculateCountdown, 1000);

    return () => clearInterval(timer);
  }, [schedules]);

  // 5. Handler Download CSV Riwayat Harian
  const handleDownloadCSV = () => {
    if (feedingLogs.length === 0) {
      alert("Belum ada riwayat pemberian pakan hari ini untuk diunduh.");
      return;
    }

    const headers = ["Tanggal", "Waktu (WIB)", "Keterangan", "Tipe Pemicu", "Jumlah Pakan (g)"];
    const rows = feedingLogs.map((log) => [
      currentDate,
      log.time,
      log.label,
      log.trigger,
      log.portion,
    ]);

    rows.push(["TOTAL", "", "", "", totalFeedToday]);

    const csvContent = [
      headers.join(","),
      ...rows.map((row) => row.join(",")),
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `riwayat-pakan-${currentDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // 6. Handler Modal Popup Schedule
  const handleOpenModal = () => {
    setTempSchedules(JSON.parse(JSON.stringify(schedules)));
    setIsModalOpen(true);
  };

  const handleHourChange = (index, newHour) => {
    const updated = [...tempSchedules];
    const currentMinute = updated[index].time.split(':')[1] || '00';
    updated[index].time = `${newHour}:${currentMinute}`;
    setTempSchedules(updated);
  };

  const handleMinuteChange = (index, newMinute) => {
    const updated = [...tempSchedules];
    const currentHour = updated[index].time.split(':')[0] || '00';
    updated[index].time = `${currentHour}:${newMinute}`;
    setTempSchedules(updated);
  };

  const handlePortionChange = (index, newPortion) => {
    const val = Math.max(0, Number(newPortion));
    const updated = [...tempSchedules];

    if (isEqualPortions) {
      updated.forEach(item => item.portion = val);
    } else {
      updated[index].portion = val;
    }
    setTempSchedules(updated);
  };

  const handleEqualCheckbox = (e) => {
    const checked = e.target.checked;
    setIsEqualPortions(checked);

    if (checked && tempSchedules.length > 0) {
      const basePortion = tempSchedules[0].portion;
      const updated = tempSchedules.map(item => ({ ...item, portion: basePortion }));
      setTempSchedules(updated);
    }
  };

  const handleSave = () => {
    setSchedules(tempSchedules);
    setIsModalOpen(false);
  };

  return (
    <div className="min-h-screen bg-checkerboard font-saeda flex flex-col items-center">
      {/* Custom Scrollbar */}
      <style>{`
        .history-scroll::-webkit-scrollbar {
          width: 6px;
        }
        .history-scroll::-webkit-scrollbar-track {
          background: #F3E5C8;
          border-radius: 9999px;
        }
        .history-scroll::-webkit-scrollbar-thumb {
          background: #8C3B0B;
          border-radius: 9999px;
        }
        .history-scroll::-webkit-scrollbar-thumb:hover {
          background: #692515;
        }
      `}</style>
      
      {/* Navbar Atas */}
      <header className="w-full bg-[#1E5C2B] text-white px-6 py-3 flex justify-between items-center shadow-md">
        <div className="flex items-center gap-2">
          <span className="text-xl">🐔</span>
          <h1 className="text-lg md:text-xl font-bold tracking-wide">
            Selamat Datang, {username}!
          </h1>
        </div>

        <div className="flex items-center gap-4 text-sm font-semibold">
          <button className="hover:opacity-80 transition text-lg" title="Notifikasi">🔔</button>
          <button 
            onClick={() => setIsLogoutModalOpen(true)}
            className="flex items-center gap-1.5 hover:underline transition cursor-pointer"
          >
            <span>➔]</span> Keluar
          </button>
        </div>
      </header>

      {/* Konten Utama */}
      <main className="w-full max-w-4xl px-4 py-8 flex-1 flex flex-col gap-6">
        
        {/* Kartu Utama: PAKAN BERIKUTNYA & Countdown */}
        <div className="bg-[#FFF8E7] rounded-3xl p-6 md:p-8 text-center shadow-lg border-2 border-[#F3A831]/20">
          <h2 className="text-2xl md:text-3xl font-extrabold text-[#3B1E13] tracking-wider mb-2">
            PAKAN BERIKUTNYA:
          </h2>
          <div className="text-6xl md:text-8xl font-black text-[#1E822F] tracking-tight">
            {timeLeft.hours}:{timeLeft.minutes}:{timeLeft.seconds}
          </div>
        </div>

        {/* Baris 3 Kartu Menu */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-6">
          
          {/* Kartu 1: KAPASITAS PAKAN */}
          <div className="bg-[#F3A831] rounded-3xl p-5 h-64 flex flex-col justify-between shadow-md">
            <h3 className="text-xl font-extrabold text-[#3B1E13] text-center leading-tight">
              KAPASITAS<br />PAKAN
            </h3>

            <div className="flex items-center justify-center gap-4 my-auto px-2">
              {/* Indikator 3 Bar Kapasitas */}
              <div className="flex flex-col gap-2 w-20">
                <div 
                  className={`h-7 rounded-md transition-colors duration-300 ${
                    foodCapacity.percentage > 80 ? 'bg-[#78B159]' : 'bg-[#FFF8E7]'
                  }`}
                />
                <div 
                  className={`h-7 rounded-md transition-colors duration-300 ${
                    foodCapacity.percentage >= 40 ? 'bg-[#78B159]' : 'bg-[#FFF8E7]'
                  }`}
                />
                <div 
                  className={`h-7 rounded-md transition-colors duration-300 ${
                    foodCapacity.percentage > 0 ? 'bg-[#78B159]' : 'bg-[#FFF8E7]'
                  }`}
                />
              </div>

              {/* Angka Persentase & Berat Gram */}
              <div className="flex flex-col items-center">
                <span className="text-4xl md:text-5xl font-black text-[#FFF8E7] leading-none tracking-tight">
                  {foodCapacity.percentage}%
                </span>
                <div className="w-full h-1.5 bg-[#692515] rounded-full my-1.5" />
                <span className="text-2xl md:text-3xl font-black text-[#692515] leading-none">
                  {foodCapacity.grams}g
                </span>
              </div>
            </div>
          </div>

          {/* Kartu 2: RIWAYAT */}
          <div className="bg-[#FFF8E7] rounded-3xl p-5 h-64 flex flex-col justify-between shadow-md border border-[#B75109]/15">
            <div>
              <div className="flex items-center justify-between">
                <h3 className="text-xl font-extrabold text-[#9E470E] leading-tight">
                  RIWAYAT
                </h3>
                <button
                  onClick={handleDownloadCSV}
                  title="Unduh Riwayat Harian (CSV)"
                  className="bg-[#9E470E] hover:bg-[#7d370a] text-white text-[11px] font-extrabold px-2.5 py-1 rounded-full transition cursor-pointer flex items-center gap-1 shadow-2xs"
                >
                  <span>📥</span> CSV
                </button>
              </div>
              <p className="text-xs font-extrabold text-[#8C3B0B]/80 mt-0.5 mb-2">
                {currentDate}
              </p>
            </div>

            {/* List Baris Pil dengan Scrollbar Internal */}
            <div className="history-scroll flex-1 overflow-y-auto flex flex-col gap-2 pr-1.5">
              {feedingLogs.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs font-bold text-[#8C3B0B]/60 text-center px-2">
                  Belum ada riwayat pemberian pakan hari ini.
                </div>
              ) : (
                feedingLogs.map((log) => (
                  <div 
                    key={log.id} 
                    className="border-2 border-[#9E470E]/60 bg-[#FEF2DC]/70 pl-3 pr-1.5 py-1 rounded-full flex justify-between items-center shrink-0"
                  >
                    <span className="text-xs font-extrabold text-[#8C3B0B] truncate">
                      {log.trigger === 'Otomatis' ? '⏰' : '⚡'} {log.label}: {log.time} WIB
                    </span>

                    <span className="border-2 border-[#9E470E]/60 bg-[#FFF8E7] text-[#8C3B0B] font-black text-xs px-2.5 py-0.5 rounded-full ml-1 shrink-0">
                      {log.portion}g
                    </span>
                  </div>
                ))
              )}
            </div>

            {/* Footer Akumulasi Total */}
            <div className="pt-2 mt-1 text-center">
              <span className="text-lg font-black text-[#8C3B0B] tracking-wide">
                TOTAL: {totalFeedToday}g
              </span>
            </div>
          </div>

          {/* Kartu 3: JADWAL */}
          <div 
            onClick={handleOpenModal}
            className="bg-[#78B159] hover:bg-[#6ca44e] transition cursor-pointer rounded-3xl p-5 h-64 flex flex-col shadow-md group relative"
          >
            <div className="flex justify-between items-center mb-2">
              <h3 className="text-xl font-extrabold text-white">
                JADWAL
              </h3>
              <span className="text-xs bg-black/20 text-white px-2.5 py-1 rounded-md font-bold group-hover:bg-black/30">
                ✏️ Ubah
              </span>
            </div>

            {/* Menampilkan 4 Jadwal Sesi */}
            <div className="flex flex-col gap-1.5 overflow-y-auto pr-1">
              {schedules.map((item) => (
                <div key={item.id} className="bg-black/10 hover:bg-black/20 transition py-1.5 px-3 rounded-xl flex justify-between items-center text-white font-bold text-xs md:text-sm">
                  <span>⏰ {item.name}: {item.time} WIB</span>
                  <span className="bg-white/20 px-2 py-0.5 rounded-lg text-xs">{item.portion}g</span>
                </div>
              ))}
            </div>
          </div>

        </div>

      </main>

      {/* Footer Kecil */}
      <footer className="w-full py-4 px-4 flex justify-center items-center">
        <div className="bg-[#FFF8E7]/90 border border-[#F3A831]/40 px-4 py-1.5 rounded-full shadow-xs text-xs font-bold text-[#3B1E13] text-center">
          Copyright © 2026 KIRA Proyek Sistem IoT
        </div>
      </footer>

      {/* ================= POPUP MODAL JADWAL ================= */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-[#FFF8E7] rounded-3xl p-6 md:p-7 w-full max-w-lg shadow-2xl relative border-4 border-[#F3A831]/30 max-h-[90vh] overflow-y-auto">
            
            {/* Tombol Tutup (X) */}
            <button 
              onClick={() => setIsModalOpen(false)}
              className="absolute top-4 right-4 bg-[#E28527] hover:bg-[#c9711c] text-white w-9 h-9 rounded-full font-black text-lg flex items-center justify-center shadow-md transition cursor-pointer z-10"
            >
              ✕
            </button>

            <h2 className="text-2xl font-black text-[#3B1E13] mb-4 text-center">
              Pengaturan Jadwal
            </h2>

            {/* List 4 Sesi Pengaturan */}
            <div className="flex flex-col gap-3 mb-5">
              {tempSchedules.map((session, index) => {
                const [hh, mm] = session.time.split(':');
                return (
                  <div key={session.id} className="flex gap-2 md:gap-3 items-center">
                    
                    {/* Kotak Sesi + Jam & Menit Dropdown */}
                    <div className={`${session.color} text-white rounded-2xl px-3 md:px-4 py-2.5 flex-1 flex items-center justify-between shadow-md`}>
                      <div className="flex items-center gap-2 min-w-[75px]">
                        <span className="text-xl">{session.icon}</span>
                        <span className="text-xs md:text-sm font-black tracking-wide">{session.name}</span>
                      </div>

                      {/* Select Custom Jam & Menit */}
                      <div className="flex items-center gap-1 bg-black/20 px-2 py-1 rounded-xl border border-white/20">
                        <select
                          value={hh}
                          onChange={(e) => handleHourChange(index, e.target.value)}
                          className="bg-transparent text-white font-black text-xl md:text-2xl focus:outline-none cursor-pointer appearance-none text-center"
                        >
                          {hoursList.map(h => (
                            <option key={h} value={h} className="bg-[#3B1E13] text-white font-bold">{h}</option>
                          ))}
                        </select>
                        <span className="text-xl font-black text-white/90">:</span>
                        <select
                          value={mm}
                          onChange={(e) => handleMinuteChange(index, e.target.value)}
                          className="bg-transparent text-white font-black text-xl md:text-2xl focus:outline-none cursor-pointer appearance-none text-center"
                        >
                          {minutesList.map(m => (
                            <option key={m} value={m} className="bg-[#3B1E13] text-white font-bold">{m}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Kotak Gram Porsi */}
                    <div className="bg-[#FEF2DC] rounded-2xl px-2 md:px-3 py-2.5 w-24 md:w-28 flex items-center justify-center gap-1 shadow-md border border-[#F3A831]/40">
                      <input 
                        type="number" 
                        value={session.portion} 
                        onChange={(e) => handlePortionChange(index, e.target.value)}
                        className="w-10 md:w-12 text-center text-xl md:text-2xl font-black text-[#692515] bg-transparent focus:outline-none"
                      />
                      <span className="text-lg md:text-xl font-bold text-[#692515]">g</span>
                    </div>

                  </div>
                );
              })}
            </div>

            {/* Checkbox "Samakan semua porsi" */}
            <div className="flex items-center gap-3 mb-5 px-1">
              <input 
                type="checkbox" 
                id="equalPortions" 
                checked={isEqualPortions} 
                onChange={handleEqualCheckbox}
                className="w-5 h-5 accent-[#692515] cursor-pointer rounded"
              />
              <label 
                htmlFor="equalPortions" 
                className="text-sm md:text-base font-bold text-[#692515] cursor-pointer select-none"
              >
                Samakan semua porsi
              </label>
            </div>

            {/* Tombol Simpan & Perbarui */}
            <button 
              onClick={handleSave}
              className="w-full bg-[#1E822F] hover:bg-[#166323] text-white py-3 rounded-2xl font-black text-lg transition shadow-lg cursor-pointer tracking-wider"
            >
              SIMPAN & PERBARUI
            </button>

          </div>
        </div>
      )}

      {/* ================= POPUP MODAL KONFIRMASI KELUAR ================= */}
      {isLogoutModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-[#FFF8E7] rounded-3xl p-6 md:p-7 w-full max-w-sm shadow-2xl border-4 border-[#F3A831]/30 text-center">
            <div className="text-4xl mb-3">🐔</div>
            <h3 className="text-xl font-black text-[#3B1E13] mb-2">
              Konfirmasi Keluar
            </h3>
            <p className="text-sm md:text-base font-bold text-[#692515] mb-6">
              Apakah Anda yakin ingin keluar dari akun?
            </p>

            <div className="flex gap-3">
              <button
                onClick={() => setIsLogoutModalOpen(false)}
                className="flex-1 bg-[#FEF2DC] hover:bg-[#f5e3c3] text-[#692515] border-2 border-[#692515]/20 py-2.5 rounded-2xl font-black text-sm md:text-base transition cursor-pointer"
              >
                Batal
              </button>
              <button
                onClick={() => {
                  setIsLogoutModalOpen(false);
                  if (onLogout) onLogout();
                }}
                className="flex-1 bg-[#D94E34] hover:bg-[#b83d26] text-white py-2.5 rounded-2xl font-black text-sm md:text-base transition shadow-md cursor-pointer"
              >
                Ya, Keluar
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}