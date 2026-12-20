const BREVO_API_KEY = process.env.BREVO_API_KEY;
const EMAIL_FROM = process.env.EMAIL_FROM || 'kiraiot6@gmail.com';
const EMAIL_FROM_NAME = 'KIRA Smart Feeder';

async function sendResetPasswordEmail({ to, resetUrl }) {
  if (!BREVO_API_KEY) {
    throw new Error('Konfigurasi BREVO_API_KEY belum diatur');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': BREVO_API_KEY,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      signal: controller.signal,
      body: JSON.stringify({
        sender: {
          name: EMAIL_FROM_NAME,
          email: EMAIL_FROM,
        },
        to: [{ email: to }],
        subject: 'Reset Kata Sandi Akun KIRA',
        htmlContent: `
          <p>Kami menerima permintaan reset kata sandi untuk akun <strong>KIRA</strong> Anda.</p>
          <p>Klik tautan berikut untuk membuat kata sandi baru (berlaku 30 menit):</p>
          <p><a href="${resetUrl}">${resetUrl}</a></p>
          <p>Jika Anda tidak meminta ini, abaikan email ini.</p>
        `,
      }),
    });

    if (!response.ok) {
      const errBody = await response.text();
      throw new Error(`Brevo API error (${response.status}): ${errBody}`);
    }
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = { sendResetPasswordEmail };