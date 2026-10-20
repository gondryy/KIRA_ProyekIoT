import React, { useState, useEffect } from 'react';

export default function CountdownTimer() {
  const [timeInput, setTimeInput] = useState('08:23 PM');
  const [timeLeft, setTimeLeft] = useState({ hours: 0, minutes: 0, seconds: 0 });
  const [isFinished, setIsFinished] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  // Helper function to parse time strings like "8:23 PM", "6:30 am", "20:23"
  const getTargetDate = (timeStr) => {
    const now = new Date();
    // Regex matches formats like "8:23 PM", "08:23pm", "18:23", "6:30 AM"
    const regex = /^(\d{1,2}):(\d{2})(?:\s*([ap]\.?m\.?))?$/i;
    const match = timeStr.trim().match(regex);

    if (!match) return null;

    let hours = parseInt(match[1], 10);
    const minutes = parseInt(match[2], 10);
    const modifier = match[3] ? match[3].toLowerCase().replace(/\./g, '') : null;

    if (minutes < 0 || minutes > 59) return null;

    // Handle 12-hour AM/PM format
    if (modifier) {
      if (hours < 1 || hours > 12) return null;
      if (modifier === 'pm' && hours < 12) hours += 12;
      if (modifier === 'am' && hours === 12) hours = 0;
    } else {
      // 24-hour format validation
      if (hours < 0 || hours > 23) return null;
    }

    const target = new Date(now);
    target.setHours(hours, minutes, 0, 0);

    // If target time has already passed today, target the same time tomorrow
    if (target.getTime() <= now.getTime()) {
      target.setDate(target.getDate() + 1);
    }

    return target;
  };

  useEffect(() => {
    const targetDate = getTargetDate(timeInput);

    if (!targetDate) {
      setErrorMessage('Please enter a valid time (e.g., 8:23 PM or 18:30)');
      return;
    }

    setErrorMessage('');
    setIsFinished(false);

    const updateCountdown = () => {
      const now = new Date().getTime();
      const difference = targetDate.getTime() - now;

      if (difference <= 0) {
        setTimeLeft({ hours: 0, minutes: 0, seconds: 0 });
        setIsFinished(true);
        return;
      }

      const hours = Math.floor((difference / (1000 * 60 * 60)) % 24);
      const minutes = Math.floor((difference / 1000 / 60) % 60);
      const seconds = Math.floor((difference / 1000) % 60);

      setTimeLeft({ hours, minutes, seconds });
    };

    // Initial call
    updateCountdown();

    // Update every second
    const interval = setInterval(updateCountdown, 1000);

    return () => clearInterval(interval);
  }, [timeInput]);

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-slate-900 text-white p-6">
      <div className="w-full max-w-md bg-slate-800 rounded-2xl p-8 shadow-xl border border-slate-700">
        <h1 className="text-2xl font-bold text-center mb-6 text-indigo-400">
          Target Time Countdown
        </h1>

        {/* Input Field */}
        <div className="mb-6">
          <label className="block text-sm font-medium text-slate-300 mb-2">
            Target Time (e.g., 8:23 PM, 6:30 AM)
          </label>
          <input
            type="text"
            value={timeInput}
            onChange={(e) => setTimeInput(e.target.value)}
            placeholder="e.g. 8:23 PM"
            className="w-full px-4 py-3 bg-slate-900 border border-slate-700 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
          />
          {errorMessage && (
            <p className="mt-2 text-sm text-red-400">{errorMessage}</p>
          )}
        </div>

        {/* Countdown Display */}
        {isFinished ? (
          <div className="text-center py-6 bg-emerald-950/40 border border-emerald-500/30 rounded-xl">
            <span className="text-2xl font-bold text-emerald-400">
              🎉 Time's up!
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-4 text-center">
            {/* Hours */}
            <div className="bg-slate-900/80 border border-slate-700 p-4 rounded-xl">
              <span className="block text-4xl font-extrabold text-indigo-400 font-mono">
                {String(timeLeft.hours).padStart(2, '0')}
              </span>
              <span className="text-xs uppercase text-slate-400 mt-1 block">
                Hours
              </span>
            </div>

            {/* Minutes */}
            <div className="bg-slate-900/80 border border-slate-700 p-4 rounded-xl">
              <span className="block text-4xl font-extrabold text-indigo-400 font-mono">
                {String(timeLeft.minutes).padStart(2, '0')}
              </span>
              <span className="text-xs uppercase text-slate-400 mt-1 block">
                Minutes
              </span>
            </div>

            {/* Seconds */}
            <div className="bg-slate-900/80 border border-slate-700 p-4 rounded-xl">
              <span className="block text-4xl font-extrabold text-indigo-400 font-mono">
                {String(timeLeft.seconds).padStart(2, '0')}
              </span>
              <span className="text-xs uppercase text-slate-400 mt-1 block">
                Seconds
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}