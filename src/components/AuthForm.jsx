import { useState } from 'react';

const API_USERS_URL = 'https://kiraprojectiot.onrender.com';

export default function AuthForm({ onLogin }) {
  // Mode tampilan: 'login' | 'signup' | 'forgot'
  const [mode, setMode] = useState('login');
  const [isLoading, setIsLoading] = useState(false);

  // INPUT FORM STATE
  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    password: '',
    confirmPassword: '',
  });

  const handleChange = (e) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    // Mode Lupa Kata Sandi
    if (mode === 'forgot') {
      alert(`Instruksi reset kata sandi telah dikirim ke ${formData.email}!`);
      setMode('login');
      return;
    }

    setIsLoading(true);

    try {
      // Mode Login
      if (mode === 'login') {
        const response = await fetch(`${API_USERS_URL}/api/users/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: formData.email,
            password: formData.password,
          }),
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
          alert(result.message || 'Email atau kata sandi salah!');
          return;
        }

        localStorage.setItem('kira_token', result.token);
        if (onLogin) {
          onLogin(result.user);
        }
      }
      // Mode Daftar (Register lalu otomatis Login)
      else if (mode === 'signup') {
        if (formData.password !== formData.confirmPassword) {
          alert('Password dan Konfirmasi Password tidak cocok!');
          return;
        }

        const regResponse = await fetch(`${API_USERS_URL}/api/users/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: formData.email,
            password: formData.password,
            name: formData.fullName,
            phoneNumber: '-',
          }),
        });

        const regResult = await regResponse.json();

        if (!regResponse.ok || !regResult.success) {
          alert(regResult.message || regResult.error || 'Gagal mendaftar!');
          return;
        }

        // Otomatis login setelah registrasi berhasil agar mendapat token & user.id
        const loginResponse = await fetch(`${API_USERS_URL}/api/users/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: formData.email,
            password: formData.password,
          }),
        });

        const loginResult = await loginResponse.json();
        if (loginResponse.ok && loginResult.success) {
          localStorage.setItem('kira_token', loginResult.token);
          alert('Berhasil Mendaftar!');
          if (onLogin) {
            onLogin(loginResult.user);
          }
        } else {
          alert('Registrasi berhasil! Silakan masuk menggunakan akun Anda.');
          setMode('login');
        }
      }
    } catch (error) {
      console.error('Auth error:', error);
      alert('Gagal terhubung ke server backend (pastikan server backend aktif).');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-checkerboard text-[#692515] flex items-center justify-center p-4">
      <div className="bg-[#FEF2DC] p-8 rounded-2xl shadow-xl w-full max-w-md">
        {/* Header Form */}
        <div className="text-center mb-8">
          <h2 className="text-3xl font-bold text-[#3B1A13]">
            {mode === 'login' && 'Selamat Datang'}
            {mode === 'signup' && 'Buat Akun Baru'}
            {mode === 'forgot' && 'Reset Kata Sandi'}
          </h2>
          <p className="text-[#1A6417] text-sm mt-2">
            {mode === 'login' && 'Masukkan detail akun Anda untuk masuk'}
            {mode === 'signup' && 'Isi formulir di bawah ini untuk mendaftar'}
            {mode === 'forgot' && 'Masukkan email Anda untuk menerima tautan reset'}
          </p>
        </div>

        {/* LOGIN / SIGNUP / FORGOT FORM */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'signup' && (
            <div>
              <label className="block text-sm font-medium text-[#B15406] mb-1">
                Nama Lengkap
              </label>
              <input
                type="text"
                name="fullName"
                value={formData.fullName}
                onChange={handleChange}
                placeholder="MbahnyaDarus67"
                required
                className="w-full px-4 py-2 border border-[#B15406] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
              />
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-[#B15406] mb-1">
              Alamat Email
            </label>
            <input
              type="email"
              name="email"
              value={formData.email}
              onChange={handleChange}
              placeholder="mbahnyadarus@gmail.com"
              required
              className="w-full px-4 py-2 border border-[#B15406] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
            />
          </div>

          {mode !== 'forgot' && (
            <div>
              <label className="block text-sm font-medium text-[#B15406] mb-1">
                Kata Sandi
              </label>
              <input
                type="password"
                name="password"
                value={formData.password}
                onChange={handleChange}
                placeholder="••••••••"
                required
                className="w-full px-4 py-2 border border-[#B15406] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
              />
            </div>
          )}

          {mode === 'signup' && (
            <div>
              <label className="block text-sm font-medium text-[#B15406] mb-1">
                Konfirmasi Kata Sandi
              </label>
              <input
                type="password"
                name="confirmPassword"
                value={formData.confirmPassword}
                onChange={handleChange}
                placeholder="••••••••"
                required
                className="w-full px-4 py-2 border border-[#B15406] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
              />
            </div>
          )}

          {mode === 'login' && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setMode('forgot')}
                className="text-sm text-[#B15406] hover:underline bg-transparent border-0 p-0 cursor-pointer"
              >
                Lupa kata sandi?
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="w-full bg-[#F8B32A] text-white py-2 rounded-lg font-semibold hover:bg-[#B04F02] transition duration-200 shadow-md hover:shadow-lg mt-2 disabled:opacity-60 cursor-pointer"
          >
            {isLoading
              ? 'Memproses...'
              : mode === 'login'
              ? 'Masuk'
              : mode === 'signup'
              ? 'Daftar'
              : 'Kirim Link Reset'}
          </button>
        </form>

        {/* SWITCH TOGGLE LINKS */}
        <div className="mt-6 text-center text-sm text-[#B15406]">
          {mode === 'login' && (
            <p>
              Belum punya akun?{' '}
              <button
                type="button"
                onClick={() => setMode('signup')}
                className="text-[#1A6417] font-semibold hover:underline ml-1 cursor-pointer"
              >
                Daftar sekarang
              </button>
            </p>
          )}
          {mode === 'signup' && (
            <p>
              Sudah punya akun?{' '}
              <button
                type="button"
                onClick={() => setMode('login')}
                className="text-[#1A6417] font-semibold hover:underline ml-1 cursor-pointer"
              >
                Masuk di sini
              </button>
            </p>
          )}
          {mode === 'forgot' && (
            <p>
              Ingat kata sandi?{' '}
              <button
                type="button"
                onClick={() => setMode('login')}
                className="text-[#1A6417] font-semibold hover:underline ml-1 cursor-pointer"
              >
                Kembali ke Masuk
              </button>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}