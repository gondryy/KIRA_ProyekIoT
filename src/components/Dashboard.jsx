import { useState, useEffect, useCallback, useMemo } from 'react';

const API_BASE_URL = 'https://kiraprojectiot.onrender.com';
const ADMIN_EMAIL = 'kiraiot6@gmail.com';

// 1. Capacity & schedule constants (aligned with 28.8 L @ ~0.60 kg/L)
export const MAX_CAPACITY_GRAMS = 17280; // was 20000
export const GRAMS_PER_OPEN = 50;
export const MIN_PORTION_GRAMS = 50;
export const MAX_PORTION_GRAMS = 600;

// 2. Remaining weight calculation from VL53L0X remainingPct
export function estimateRemainingGrams(remainingPct) {
  const clampedPct = Math.max(0, Math.min(100, Number(remainingPct) || 0));
  return Math.round((clampedPct / 100) * MAX_CAPACITY_GRAMS);
}

// 3. Valve open-count helper for the schedule modal (e.g., 100g -> 2x buka)
export function gramsToOpenCount(portionGrams) {
  const parsed = Number(portionGrams) || 0;
  return Math.max(0, Math.round(parsed / GRAMS_PER_OPEN));
}

// 4. Three-tier indicator helper (>80%, >=40%, >0%) + <=5% critical warning check
export function getCapacityTier(remainingPct) {
  const pct = Number(remainingPct) || 0;
  if (pct > 80) return { label: "Aman", level: "high", isCritical: false };
  if (pct >= 40) return { label: "Pantau", level: "medium", isCritical: false };
  if (pct > 0) return { label: "Mendesak", level: "low", isCritical: pct <= 5 };
  return { label: "Kosong", level: "empty", isCritical: true };
}

const PORTION_OPTIONS = Array.from(
  { length: Math.floor((MAX_PORTION_GRAMS - MIN_PORTION_GRAMS) / GRAMS_PER_OPEN) + 1 },
  (_, i) => MIN_PORTION_GRAMS + i * GRAMS_PER_OPEN
);

const SESSION_TEMPLATES = [
  { id: 1, dbId: null, name: "Sesi 1", time: "05:00", portion: 50, icon: "☀️", color: "bg-[#8CB253]" },
  { id: 2, dbId: null, name: "Sesi 2", time: "11:00", portion: 50, icon: "🌤️", color: "bg-[#E68128]" },
  { id: 3, dbId: null, name: "Sesi 3", time: "16:30", portion: 50, icon: "🌅", color: "bg-[#F3A831]" },
];

const formatDateDDMMYYYY = (dateObj = new Date()) => {
  const day = String(dateObj.getDate()).padStart(2, '0');
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const year = dateObj.getFullYear();
  return `${day}-${month}-${year}`;
};

const formatTimeHHMM = (dateObj) => {
  const hh = String(dateObj.getHours()).padStart(2, '0');
  const mm = String(dateObj.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
};

const decodeJwtPayload = (token) => {
  try {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => `%${`00${c.charCodeAt(0).toString(16)}`.slice(-2)}`)
        .join('')
    );
    return JSON.parse(jsonPayload);
  } catch {
    return null;
  }
};

const escapeCsvCell = (value) => {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

export default function Dashboard({ user, username = "MbahnyaDarus67", onLogout }) {
  const token = useMemo(
    () =>
      user?.token ||
      localStorage.getItem('token') ||
      localStorage.getItem('kira_token') ||
      '',
    [user]
  );

  const decodedToken = useMemo(() => decodeJwtPayload(token), [token]);

  const effectiveRole = useMemo(() => {
    const email = (user?.email || decodedToken?.email || '').toLowerCase();
    const role = (user?.role || decodedToken?.role || '').toLowerCase();
    if (email === ADMIN_EMAIL || role === 'admin') return 'admin';
    return 'user';
  }, [user, decodedToken]);

  const isAdmin = effectiveRole === 'admin';
  const activeUsername = user?.username || decodedToken?.username || username;

  // 1. State Utama Jadwal Pakan
  const [schedules, setSchedules] = useState(SESSION_TEMPLATES);
  const [isSavingSchedule, setIsSavingSchedule] = useState(false);

  // 2. State Kapasitas Pakan (Data dari Sensor VL53L0X)
  const [foodCapacity, setFoodCapacity] = useState({
    percentage: 0,
    grams: 0,
  });
  // 2b. State Status Urgensi Restock (Fuzzy Mamdani)
  const [fuzzyStatus, setFuzzyStatus] = useState(null);

  // 3. State Tanggal Aktif & Seluruh Riwayat Pemberian Pakan
  const [currentDate, setCurrentDate] = useState(() => formatDateDDMMYYYY());
  const [allFeedingLogs, setAllFeedingLogs] = useState([]);

  // 4. State Audit Log (Khusus Admin)
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);
  const [auditLogs, setAuditLogs] = useState([]);
  const [isLoadingAudit, setIsLoadingAudit] = useState(false);
  const [auditError, setAuditError] = useState('');

  // State Modal Unduh CSV Riwayat Pakan
  const [isCsvModalOpen, setIsCsvModalOpen] = useState(false);
  const [csvRange, setCsvRange] = useState('1d');

  // Ambil daftar jadwal dari Backend
  const fetchSchedules = useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/schedules`);
      const result = await response.json();

      if (response.ok && result.success && Array.isArray(result.data) && result.data.length > 0) {
        const mapped = SESSION_TEMPLATES.map((tpl, idx) => {
          const dbItem = result.data[idx];
          if (!dbItem) return tpl;
          const opens = dbItem.openCount ?? dbItem.durationSeconds ?? 1;
          const rawPortion = Math.round(opens * GRAMS_PER_OPEN);
          const clampedPortion = Math.min(
            MAX_PORTION_GRAMS,
            Math.max(MIN_PORTION_GRAMS, Math.round(rawPortion / GRAMS_PER_OPEN) * GRAMS_PER_OPEN)
          );
          return {
            ...tpl,
            dbId: dbItem.id,
            time: dbItem.feedingTime,
            portion: clampedPortion,
          };
        });
        setSchedules(mapped);
      }
    } catch (error) {
      console.error('Gagal memuat jadwal dari backend:', error);
    }
  }, []);

  // Ambil data sensor laser (TELEMETRY) & riwayat pakan (FEEDING_EVENT)
  const fetchLogsAndTelemetry = useCallback(async () => {
    try {
      const telemetryRes = await fetch(`${API_BASE_URL}/api/logs?type=TELEMETRY&limit=1`);
      const telemetryResult = await telemetryRes.json();

      if (telemetryRes.ok && telemetryResult.success && telemetryResult.data.length > 0) {
        const latest = telemetryResult.data[0];
        const pct = Math.min(100, Math.max(0, Math.round(latest.remainingPct ?? 0)));
        const grams = Math.round((pct / 100) * MAX_CAPACITY_GRAMS);
        setFoodCapacity({ percentage: pct, grams });
      }

      const eventRes = await fetch(`${API_BASE_URL}/api/logs?type=FEEDING_EVENT&limit=200`);
      const eventResult = await eventRes.json();

      if (eventRes.ok && eventResult.success && Array.isArray(eventResult.data)) {
        const formattedEvents = eventResult.data.map((log) => {
          const rawDate = new Date(log.createdAt);
          const isManual = (log.triggerSource || '').toLowerCase().includes('manual');
          const opens = log.durationSeconds || 0;
          return {
            id: log.id,
            rawDate,
            dateStr: formatDateDDMMYYYY(rawDate),
            label: isManual ? 'Manual' : (log.triggerSource || 'Otomatis'),
            time: formatTimeHHMM(rawDate),
            trigger: isManual ? 'Manual' : 'Otomatis',
            openCount: opens,
            portion: Math.round(opens * GRAMS_PER_OPEN),
          };
        });

        setAllFeedingLogs(formattedEvents);
      }
    } catch (error) {
      console.error('Gagal memuat data telemetri/riwayat:', error);
    }
  }, []);

  // Ambil Audit Log khusus Admin
  const fetchAuditLogs = useCallback(async () => {
    if (!isAdmin) return;
    if (!token) {
      setAuditError('Sesi login tidak ditemukan.');
      return;
    }

    setIsLoadingAudit(true);
    setAuditError('');
    try {
      const res = await fetch(`${API_BASE_URL}/api/schedules/audit-logs`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const result = await res.json().catch(() => ({}));

      if (!res.ok || !result.success) {
        throw new Error(result.message || 'Gagal memuat audit log');
      }

      setAuditLogs(Array.isArray(result.data) ? result.data : []);
    } catch (error) {
      console.error('Gagal memuat audit log:', error);
      setAuditError(error.message || 'Gagal memuat audit log');
    } finally {
      setIsLoadingAudit(false);
    }
  }, [isAdmin, token]);

  // Ambil status urgensi restock dari mesin Fuzzy Mamdani (Backend)
  const fetchFuzzyStatus = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/fuzzy/restock-status`);
      const result = await res.json();
      if (res.ok && result.success && result.data) {
        setFuzzyStatus(result.data);
      }
    } catch (error) {
      console.error('Gagal memuat status fuzzy restock:', error);
    }
  }, []);

  useEffect(() => {
    fetchSchedules();
    fetchLogsAndTelemetry();
    fetchFuzzyStatus();

    const interval = setInterval(() => {
      fetchLogsAndTelemetry();
      fetchFuzzyStatus();
    }, 5000);

    return () => clearInterval(interval);
  }, [fetchSchedules, fetchLogsAndTelemetry, fetchFuzzyStatus]);

  useEffect(() => {
    const dayWatcher = setInterval(() => {
      const todayStr = formatDateDDMMYYYY(new Date());
      if (todayStr !== currentDate) {
        setCurrentDate(todayStr);
      }
    }, 1000);

    return () => clearInterval(dayWatcher);
  }, [currentDate]);

  const handleOpenAuditModal = async () => {
    if (!isAdmin) return;
    setIsAuditModalOpen(true);
    await fetchAuditLogs();
  };

  const todayFeedingLogs = allFeedingLogs.filter((log) => log.dateStr === currentDate);
  const totalFeedToday = todayFeedingLogs.reduce((total, log) => total + log.portion, 0);

  const getFilteredLogsForCsv = (range) => {
    const now = new Date();
    if (range === '1d') {
      return allFeedingLogs.filter((log) => log.dateStr === currentDate);
    }
    const days = range === '7d' ? 7 : 30;
    const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1), 0, 0, 0, 0);
    return allFeedingLogs.filter((log) => log.rawDate >= cutoff);
  };

  const selectedCsvLogs = getFilteredLogsForCsv(csvRange);
  const selectedCsvTotalGrams = selectedCsvLogs.reduce((sum, log) => sum + log.portion, 0);

  const hoursList = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
  const minutesList = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isLogoutModalOpen, setIsLogoutModalOpen] = useState(false);
  const [tempSchedules, setTempSchedules] = useState([]);
  const [isEqualPortions, setIsEqualPortions] = useState(false);
  const [timeLeft, setTimeLeft] = useState({ hours: '00', minutes: '00', seconds: '00' });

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

  const handleExecuteDownloadCSV = () => {
    if (selectedCsvLogs.length === 0) {
      alert("Tidak ada riwayat pemberian pakan pada rentang waktu yang dipilih.");
      return;
    }

    const rangeLabelMap = {
      '1d': `hari-ini-${currentDate}`,
      '7d': `7-hari-terakhir-${currentDate}`,
      '30d': `1-bulan-terakhir-${currentDate}`,
    };

    const headers = ["Tanggal", "Waktu (WIB)", "Keterangan", "Tipe Pemicu", "Jumlah Buka (x50g)", "Jumlah Pakan (g)"];
    const rows = selectedCsvLogs.map((log) => [
      log.dateStr,
      log.time,
      log.label,
      log.trigger,
      log.openCount,
      log.portion,
    ]);

    rows.push(["TOTAL", "", "", "", "", selectedCsvTotalGrams]);

    const csvContent = [
      headers.map(escapeCsvCell).join(","),
      ...rows.map((row) => row.map(escapeCsvCell).join(",")),
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `riwayat-pakan-${rangeLabelMap[csvRange]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setIsCsvModalOpen(false);
  };

  // Download CSV Khusus Audit Log (Admin)
  const handleDownloadAuditCSV = () => {
    if (!isAdmin) return;
    if (auditLogs.length === 0) {
      alert("Belum ada data audit log untuk diunduh.");
      return;
    }

    const headers = ["Tanggal", "Waktu (WIB)", "Username", "Aksi", "Detail"];
    const rows = auditLogs.map((item) => {
      const dt = new Date(item.createdAt);
      const actorUsername = item.user?.username || item.username || "unknown";
      return [
        formatDateDDMMYYYY(dt),
        formatTimeHHMM(dt),
        actorUsername,
        item.action || "",
        item.detail || "",
      ];
    });

    const csvContent = [
      headers.map(escapeCsvCell).join(","),
      ...rows.map((row) => row.map(escapeCsvCell).join(",")),
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `audit-log-jadwal-${currentDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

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
    const val = Number(newPortion);
    const updated = [...tempSchedules];

    if (isEqualPortions) {
      updated.forEach((item) => {
        item.portion = val;
      });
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
      const updated = tempSchedules.map((item) => ({ ...item, portion: basePortion }));
      setTempSchedules(updated);
    }
  };

  const handleSave = async () => {
    if (!token) {
      alert('Sesi login tidak ditemukan. Silakan keluar dan masuk kembali.');
      return;
    }

    const invalidSession = tempSchedules.find(
      (s) =>
        !Number.isFinite(Number(s.portion)) ||
        Number(s.portion) < MIN_PORTION_GRAMS ||
        Number(s.portion) > MAX_PORTION_GRAMS ||
        Number(s.portion) % GRAMS_PER_OPEN !== 0
    );

    if (invalidSession) {
      alert(`Porsi setiap sesi harus kelipatan ${GRAMS_PER_OPEN}g (${MIN_PORTION_GRAMS}g - ${MAX_PORTION_GRAMS}g).`);
      return;
    }

    setIsSavingSchedule(true);
    try {
      const existingIds = schedules.filter((s) => s.dbId).map((s) => s.dbId);
      const deleteResponses = await Promise.all(
        existingIds.map((id) =>
          fetch(`${API_BASE_URL}/api/schedules/${id}`, {
            method: 'DELETE',
            headers: {
              Authorization: `Bearer ${token}`,
            },
          })
        )
      );

      const failedDelete = deleteResponses.find((res) => !res.ok);
      if (failedDelete) {
        const errData = await failedDelete.json().catch(() => ({}));
        throw new Error(errData.message || 'Gagal menghapus jadwal lama');
      }

      const createResponses = await Promise.all(
        tempSchedules.map((session) =>
          fetch(`${API_BASE_URL}/api/schedules`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              feedingTime: session.time,
              portionGrams: Number(session.portion),
            }),
          })
        )
      );

      const failedCreate = createResponses.find((res) => !res.ok);
      if (failedCreate) {
        const errData = await failedCreate.json().catch(() => ({}));
        throw new Error(errData.message || 'Gagal menyimpan jadwal baru');
      }

      await fetchSchedules();
      await fetchFuzzyStatus();
      if (isAdmin && isAuditModalOpen) {
        await fetchAuditLogs();
      }
      setIsModalOpen(false);
    } catch (error) {
      console.error('Gagal menyimpan jadwal:', error);
      alert(error.message || 'Gagal menyimpan jadwal ke server.');
    } finally {
      setIsSavingSchedule(false);
    }
  };

const urgencyStyle = useMemo(() => {
    const status = fuzzyStatus?.urgencyStatus;
    if (status === 'Mendesak') {
      return {
        badge: 'bg-[#D94E34] text-white',
        bar: 'bg-[#D94E34]',
        border: 'border-[#D94E34]/40',
        label: '🚨 MENDESAK',
      };
    }
    if (status === 'Pantau') {
      return {
        badge: 'bg-[#E68128] text-white',
        bar: 'bg-[#E68128]',
        border: 'border-[#E68128]/40',
        label: '⚠️ PANTAU',
      };
    }
    return {
      badge: 'bg-[#1E822F] text-white',
      bar: 'bg-[#1E822F]',
      border: 'border-[#1E822F]/30',
      label: '✅ AMAN',
    };
  }, [fuzzyStatus]);

  const estimatedDaysLeft = useMemo(() => {
    const daily = fuzzyStatus?.dailyScheduledGrams || 0;
    if (daily <= 0) return null;
    return (foodCapacity.grams / daily).toFixed(1);
  }, [foodCapacity.grams, fuzzyStatus]);

  const capacityTier = useMemo(
    () => getCapacityTier(foodCapacity.percentage),
    [foodCapacity.percentage]
  );

  const showLowStockWarning =
    capacityTier.isCritical ||
    capacityTier.level === 'empty' ||
    fuzzyStatus?.urgencyStatus === 'Mendesak' ||
    fuzzyStatus?.safetyOverride === true;

  return (
    <div className="min-h-screen bg-checkerboard font-saeda flex flex-col items-center">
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
            Selamat Datang, {activeUsername}!
          </h1>
          {isAdmin && (
            <span className="bg-[#F3A831] text-[#3B1E13] text-[11px] font-black px-2 py-0.5 rounded-full uppercase">
              Admin
            </span>
          )}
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
        {showLowStockWarning && (
          <div
            role="alert"
            className="bg-[#D94E34] text-white rounded-2xl px-5 py-3.5 shadow-md border-2 border-[#692515]/30 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
          >
            <div className="font-black text-sm md:text-base">
              {capacityTier.level === 'empty'
                ? '🚨 Peringatan: Kapasitas pakan kosong (0%) — segera isi ulang!'
                : `🚨 Peringatan Kritis: Kapasitas pakan ${foodCapacity.percentage}% (${capacityTier.label})`}
            </div>
            <div className="text-xs font-extrabold bg-black/20 px-3 py-1 rounded-full self-start sm:self-auto">
              {fuzzyStatus?.urgencyStatus ? `Fuzzy: ${fuzzyStatus.urgencyStatus}` : `Tier: ${capacityTier.label}`}
              {estimatedDaysLeft ? ` · ~${estimatedDaysLeft} hari` : ''}
            </div>
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-6">
          {/* Kartu 1: KAPASITAS PAKAN */}
          <div className="bg-[#F3A831] rounded-3xl p-5 h-64 flex flex-col justify-between shadow-md">
            <h3 className="text-xl font-extrabold text-[#3B1E13] text-center leading-tight">
              KAPASITAS<br />PAKAN
            </h3>
            
            <div className="flex justify-center mt-1">
              <span className={`text-[11px] font-black px-2.5 py-0.5 rounded-full ${urgencyStyle.badge}`}>
                {fuzzyStatus?.urgencyStatus ? urgencyStyle.label : capacityTier.label.toUpperCase()}
              </span>
            </div>

            <div className="flex items-center justify-center gap-4 my-auto px-2">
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
              <div className="flex items-center justify-between gap-1.5">
                <h3 className="text-xl font-extrabold text-[#9E470E] leading-tight">
                  RIWAYAT
                </h3>
                <div className="flex items-center gap-1.5">
                  {isAdmin && (
                    <button
                      onClick={handleOpenAuditModal}
                      title="Lihat Audit Log Perubahan Jadwal (Khusus Admin)"
                      className="bg-[#3B1E13] hover:bg-[#25120b] text-[#FFF8E7] text-[11px] font-extrabold px-2.5 py-1 rounded-full transition cursor-pointer flex items-center gap-1 shadow-2xs"
                    >
                      <span>🛡️</span> Audit
                    </button>
                  )}
                  <button
                    onClick={() => setIsCsvModalOpen(true)}
                    title="Pilih Rentang & Unduh Riwayat (CSV)"
                    className="bg-[#9E470E] hover:bg-[#7d370a] text-white text-[11px] font-extrabold px-2.5 py-1 rounded-full transition cursor-pointer flex items-center gap-1 shadow-2xs"
                  >
                    <span>📥</span> CSV
                  </button>
                </div>
              </div>
              <p className="text-xs font-extrabold text-[#8C3B0B]/80 mt-0.5 mb-2">
                {currentDate}
              </p>
            </div>

            <div className="history-scroll flex-1 overflow-y-auto flex flex-col gap-2 pr-1.5">
              {todayFeedingLogs.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs font-bold text-[#8C3B0B]/60 text-center px-2">
                  Belum ada riwayat pemberian pakan hari ini.
                </div>
              ) : (
                todayFeedingLogs.map((log) => (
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

      {/* ================= POPUP MODAL AUDIT LOG (KHUSUS ADMIN) ================= */}
      {isAdmin && isAuditModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-[#FFF8E7] rounded-3xl p-6 md:p-7 w-full max-w-2xl shadow-2xl relative border-4 border-[#F3A831]/30 max-h-[90vh] flex flex-col">
            <button
              onClick={() => setIsAuditModalOpen(false)}
              className="absolute top-4 right-4 bg-[#E28527] hover:bg-[#c9711c] text-white w-9 h-9 rounded-full font-black text-lg flex items-center justify-center shadow-md transition cursor-pointer z-10"
            >
              ✕
            </button>

            <h2 className="text-2xl font-black text-[#3B1E13] mb-1 text-center">
              Audit Log Jadwal
            </h2>
            <p className="text-xs font-bold text-[#8C3B0B] text-center mb-4">
              Riwayat perubahan jadwal oleh pengguna (Khusus Admin)
            </p>

            <div className="flex justify-between items-center gap-2 mb-3">
              <span className="text-xs font-extrabold text-[#692515]">
                Total Log: {auditLogs.length} data
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={fetchAuditLogs}
                  className="bg-[#FEF2DC] hover:bg-[#f5e3c3] text-[#692515] border border-[#692515]/30 text-xs font-extrabold px-3 py-1.5 rounded-xl transition cursor-pointer"
                >
                  🔄 Muat Ulang
                </button>
                <button
                  onClick={handleDownloadAuditCSV}
                  className="bg-[#1E822F] hover:bg-[#166323] text-white text-xs font-extrabold px-3 py-1.5 rounded-xl transition cursor-pointer flex items-center gap-1 shadow-xs"
                >
                  <span>📥</span> Unduh CSV
                </button>
              </div>
            </div>

            <div className="history-scroll flex-1 overflow-y-auto flex flex-col gap-2 pr-1">
              {isLoadingAudit ? (
                <div className="py-10 text-center text-sm font-bold text-[#8C3B0B]">
                  Memuat audit log...
                </div>
              ) : auditError ? (
                <div className="py-8 px-4 text-center text-sm font-bold text-[#D94E34] bg-[#FEF2DC] rounded-2xl border border-[#D94E34]/30">
                  {auditError}
                </div>
              ) : auditLogs.length === 0 ? (
                <div className="py-10 text-center text-sm font-bold text-[#8C3B0B]/70 bg-[#FEF2DC] rounded-2xl">
                  Belum ada catatan audit log jadwal.
                </div>
              ) : (
                auditLogs.map((item) => {
                  const dt = new Date(item.createdAt);
                  const actorUsername = item.user?.username || item.username || "unknown";
                  return (
                    <div
                      key={item.id}
                      className="bg-[#FEF2DC] border-2 border-[#9E470E]/30 rounded-2xl px-4 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5"
                    >
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-black px-2 py-0.5 rounded-full bg-[#3B1E13] text-[#FFF8E7]">
                            @{actorUsername}
                          </span>
                          <span
                            className={`text-[11px] font-black px-2 py-0.5 rounded-full ${
                              item.action === 'DELETE'
                                ? 'bg-[#D94E34]/15 text-[#D94E34]'
                                : 'bg-[#1E822F]/15 text-[#1E822F]'
                            }`}
                          >
                            {item.action}
                          </span>
                          <span className="text-xs font-bold text-[#8C3B0B]">
                            {formatDateDDMMYYYY(dt)} · {formatTimeHHMM(dt)} WIB
                          </span>
                        </div>
                        <p className="text-xs md:text-sm font-extrabold text-[#3B1E13] mt-1">
                          {item.detail}
                        </p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= POPUP MODAL UNDUH CSV ================= */}
      {isCsvModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-[#FFF8E7] rounded-3xl p-6 md:p-7 w-full max-w-md shadow-2xl relative border-4 border-[#F3A831]/30">
            <button
              onClick={() => setIsCsvModalOpen(false)}
              className="absolute top-4 right-4 bg-[#E28527] hover:bg-[#c9711c] text-white w-9 h-9 rounded-full font-black text-lg flex items-center justify-center shadow-md transition cursor-pointer"
            >
              ✕
            </button>

            <h2 className="text-2xl font-black text-[#3B1E13] mb-1 text-center">
              Unduh Riwayat Pakan
            </h2>
            <p className="text-xs font-bold text-[#8C3B0B] text-center mb-5">
              Pilih rentang waktu data yang ingin diekspor ke CSV
            </p>

            <div className="flex flex-col gap-2.5 mb-5">
              {[
                { id: '1d', title: 'Hari Ini (1 Hari Terakhir)', desc: `Data tanggal ${currentDate}` },
                { id: '7d', title: '7 Hari Terakhir', desc: 'Akumulasi riwayat seminggu terakhir' },
                { id: '30d', title: '1 Bulan Terakhir (30 Hari)', desc: 'Akumulasi riwayat sebulan terakhir' },
              ].map((opt) => (
                <label
                  key={opt.id}
                  onClick={() => setCsvRange(opt.id)}
                  className={`flex items-center justify-between p-3.5 rounded-2xl border-2 cursor-pointer transition ${
                    csvRange === opt.id
                      ? 'bg-[#FEF2DC] border-[#9E470E] shadow-sm'
                      : 'bg-white/60 border-[#F3A831]/30 hover:bg-[#FEF2DC]/60'
                  }`}
                >
                  <div>
                    <div className="text-sm font-black text-[#3B1E13]">{opt.title}</div>
                    <div className="text-xs font-semibold text-[#8C3B0B]/80">{opt.desc}</div>
                  </div>
                  <input
                    type="radio"
                    name="csvRange"
                    checked={csvRange === opt.id}
                    onChange={() => setCsvRange(opt.id)}
                    className="w-4 h-4 accent-[#9E470E] cursor-pointer"
                  />
                </label>
              ))}
            </div>

            <div className="bg-[#FEF2DC] border border-[#F3A831]/50 rounded-2xl px-4 py-2.5 mb-5 flex justify-between items-center text-xs font-extrabold text-[#692515]">
              <span>Jumlah Record: {selectedCsvLogs.length} data</span>
              <span>Total Pakan: {selectedCsvTotalGrams}g</span>
            </div>

            <button
              onClick={handleExecuteDownloadCSV}
              className="w-full bg-[#1E822F] hover:bg-[#166323] text-white py-3 rounded-2xl font-black text-base transition shadow-lg cursor-pointer tracking-wider flex items-center justify-center gap-2"
            >
              <span>📥</span> UNDUH FILE CSV
            </button>
          </div>
        </div>
      )}

      {/* ================= POPUP MODAL JADWAL ================= */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-[#FFF8E7] rounded-3xl p-6 md:p-7 w-full max-w-lg shadow-2xl relative border-4 border-[#F3A831]/30 max-h-[90vh] overflow-y-auto">
            <button
              onClick={() => setIsModalOpen(false)}
              className="absolute top-4 right-4 bg-[#E28527] hover:bg-[#c9711c] text-white w-9 h-9 rounded-full font-black text-lg flex items-center justify-center shadow-md transition cursor-pointer z-10"
            >
              ✕
            </button>

            <h2 className="text-2xl font-black text-[#3B1E13] mb-1 text-center">
              Pengaturan Jadwal
            </h2>
            <p className="text-xs font-bold text-[#8C3B0B] text-center mb-4">
              Tiap 1x buka = 50g · Kelipatan 50g (50g – 600g)
            </p>

            <div className="flex flex-col gap-3 mb-5">
              {tempSchedules.map((session, index) => {
                const [hh, mm] = session.time.split(':');
                const opens = Math.floor((Number(session.portion) || 0) / GRAMS_PER_OPEN);
                return (
                  <div key={session.id} className="flex gap-2 md:gap-3 items-center">
                    <div className={`${session.color} text-white rounded-2xl px-3 md:px-4 py-2.5 flex-1 flex items-center justify-between shadow-md`}>
                      <div className="flex items-center gap-2 min-w-[75px]">
                        <span className="text-xl">{session.icon}</span>
                        <span className="text-xs md:text-sm font-black tracking-wide">{session.name}</span>
                      </div>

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

                    <div className="bg-[#FEF2DC] rounded-2xl px-3 py-2.5 w-32 md:w-36 flex flex-col items-center justify-center shadow-md border border-[#F3A831]/40">
                      <div className="flex items-center justify-center gap-1 bg-[#F3E5C8]/70 px-2.5 py-0.5 rounded-xl border border-[#F3A831]/40">
                        <select
                          value={session.portion}
                          onChange={(e) => handlePortionChange(index, e.target.value)}
                          className="bg-transparent text-[#692515] font-black text-xl md:text-2xl focus:outline-none cursor-pointer appearance-none text-center"
                        >
                          {PORTION_OPTIONS.map((g) => (
                            <option key={g} value={g} className="bg-[#FFF8E7] text-[#692515] font-bold">
                              {g}
                            </option>
                          ))}
                        </select>
                        <span className="text-lg md:text-xl font-bold text-[#692515]">g</span>
                      </div>
                      <span className="text-[11px] font-extrabold text-[#8C3B0B]/80 mt-0.5">
                        {opens}x buka
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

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

            <button
              onClick={handleSave}
              disabled={isSavingSchedule}
              className="w-full bg-[#1E822F] hover:bg-[#166323] text-white py-3 rounded-2xl font-black text-lg transition shadow-lg cursor-pointer tracking-wider disabled:opacity-60"
            >
              {isSavingSchedule ? 'MENYIMPAN...' : 'SIMPAN & PERBARUI'}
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