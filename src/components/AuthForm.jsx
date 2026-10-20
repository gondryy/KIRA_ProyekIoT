import { useState } from 'react';

export default function AuthForm() {
  const [isLogin, setIsLogin] = useState(true);
  
  // INPUT FORM STATE
  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    password: '',
    confirmPassword: '',
  });

  // INPUT FORM STATE CHANGE
  const handleChange = (e) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    });
  };

  // SUBMIT FORM
  const handleSubmit = (e) => {
    e.preventDefault();
    if (isLogin) {
      console.log('Logging in with:', { email: formData.email, password: formData.password });
      alert('Berhasil Login!');
    } else {
      if (formData.password !== formData.confirmPassword) {
        alert('Password dan Konfirmasi Password tidak cocok!');
        return;
      }
      console.log('Signing up with:', formData);
      alert('Berhasil Mendaftar!');
    }
  };

  return (
    <div className="min-h-screen bg-checkerboard text-[#692515] flex items-center justify-center p-4">
      <div className="bg-[#FEF2DC] p-8 rounded-2xl shadow-xl w-full max-w-md">
        
        {/* Header Form */}
        <div className="text-center mb-8">
          <h2 className="text-3xl font-bold text-[#3B1A13]">
            {isLogin ? 'Selamat Datang' : 'Buat Akun Baru'}
          </h2>
          <p className="text-[#1A6417] text-sm mt-2">
            {isLogin
              ? 'Masukkan detail akun Anda untuk masuk'
              : 'Isi formulir di bawah ini untuk mendaftar'}
          </p>
        </div>

        {/* LOGIN/SIGNUP FORM */}
        <form onSubmit={handleSubmit} className="space-y-4">
          
          {/* FULL NAME INPUT */}
          {!isLogin && (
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

          {/* INPUT EMAIL */}
          <div>
            <label className="block text-sm font-medium text-[#B15406] mb-1">
              Alamat Email
            </label>
            <input
              type="email"
              name="email"
              value={formData.email}
              onChange={handleChange}
              placeholder="netan@yahoo.com"
              required
              className="w-full px-4 py-2 border border-[#B15406] rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent transition"
            />
          </div>

          {/* INPUT PASSWORD */}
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

          {/* INPUT PASSWORD CONFIRMATION */}
          {!isLogin && (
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

          {/* FORGOT PASSWORD */}
          {isLogin && (
            <div className="flex justify-end">
              <a href="#" className="text-sm text-[#B15406] hover:underline">
                Lupa kata sandi?
              </a>
            </div>
          )}

          {/* SUBMIT BUTTON */}
          <button
            type="submit"
            className="w-full bg-[#F8B32A] text-white py-2 rounded-lg font-semibold hover:bg-[#B04F02] transition duration-200 shadow-md hover:shadow-lg mt-2"
          >
            {isLogin ? 'Masuk' : 'Daftar'}
          </button>
        </form>

        {/* LOGIN/SIGNUP SWITCH TOGGLE */}
        <div className="mt-6 text-center text-sm text-[#B15406]">
          {isLogin ? (
            <p>
              Belum punya akun?{' '}
              <button
                type="button"
                onClick={() => setIsLogin(false)}
                className="text-[#1A6417] font-semibold hover:underline ml-1"
              >
                Daftar sekarang
              </button>
            </p>
          ) : (
            <p>
              Sudah punya akun?{' '}
              <button
                type="button"
                onClick={() => setIsLogin(true)}
                className="text-[#1A6417] font-semibold hover:underline ml-1"
              >
                Masuk di sini
              </button>
            </p>
          )}
        </div>

      </div>
    </div>
  );
}