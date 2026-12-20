const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

async function sendResetPasswordEmail({ to, resetUrl }) {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    throw new Error('Konfigurasi EMAIL_USER atau EMAIL_PASS belum diatur');
  }

  await transporter.sendMail({
    from: `"KIRA Smart Feeder" <${process.env.EMAIL_USER}>`,
    to,
    subject: 'Reset Kata Sandi Akun KIRA',
    text:
      `Kami menerima permintaan reset kata sandi untuk akun KIRA Anda.\n\n` +
      `Buka tautan berikut (berlaku 30 menit):\n${resetUrl}\n\n` +
      `Jika Anda tidak meminta ini, abaikan email ini.`,
    html: `
      <p>Kami menerima permintaan reset kata sandi untuk akun <strong>KIRA</strong> Anda.</p>
      <p><a href="${resetUrl}">Reset Kata Sandi</a> (berlaku 30 menit)</p>
      <p>Jika Anda tidak meminta ini, abaikan email ini.</p>
    `,
  });
}

module.exports = { sendResetPasswordEmail };