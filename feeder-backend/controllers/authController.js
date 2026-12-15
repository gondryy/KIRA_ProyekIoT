const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs'); // atau 'bcrypt' sesuai yang kamu pakai
const prisma = require('../config/prisma');

const ADMIN_EMAIL = 'kiraiot6@gmail.com';
const JWT_SECRET = process.env.JWT_SECRET || 'kira_secret_key_123';

exports.login = async (req, res) => {
  try {
    const { identifier, email, username, password } = req.body;
    const loginKey = (identifier || email || username || '').trim();

    if (!loginKey || !password) {
      return res.status(400).json({ success: false, message: 'Email/username dan password wajib diisi' });
    }

    const user = await prisma.user.findFirst({
      where: {
        OR: [{ email: loginKey }, { username: loginKey }],
      },
    });

    if (!user) {
      return res.status(401).json({ success: false, message: 'Akun tidak ditemukan' });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Password salah' });
    }

    const resolvedRole =
      user.email?.toLowerCase() === ADMIN_EMAIL || user.role === 'admin'
        ? 'admin'
        : 'user';

    const token = jwt.sign(
      {
        userId: user.id,
        username: user.username,
        email: user.email,
        role: resolvedRole,
      },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    return res.status(200).json({
      success: true,
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        name: user.name,
        role: resolvedRole,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};