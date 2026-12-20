const crypto = require('crypto');
const prisma = require('../config/prisma');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { sendResetPasswordEmail } = require('../utils/mailer');

const MAX_REGULAR_USERS = 3;
const ADMIN_EMAIL = 'kiraiot6@gmail.com';
const JWT_SECRET = process.env.JWT_SECRET || 'kira_secret_key_123';
const FRONTEND_URL = process.env.FRONTEND_URL || 'https://kiradashboard-sigma.vercel.app';
const RESET_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 menit

const resolveRole = (email, currentRole) => {
  const normalizedEmail = (email || '').trim().toLowerCase();
  if (normalizedEmail === ADMIN_EMAIL || currentRole === 'admin') {
    return 'admin';
  }
  return 'user';
};

exports.register = async (req, res) => {
  try {
    const { username, email, password, name, phoneNumber } = req.body;
    const normalizedEmail = email ? String(email).trim().toLowerCase() : null;
    const assignedRole = resolveRole(normalizedEmail, 'user');

    if (!username || !password || !name || !phoneNumber) {
      return res.status(400).json({
        success: false,
        message: 'Username, password, name, dan phoneNumber wajib diisi'
      });
    }

    // Batas 3 akun berlaku untuk user biasa; admin (kiraiot6@gmail.com) dikecualikan
    if (assignedRole !== 'admin') {
      const regularUserCount = await prisma.user.count({
        where: { role: 'user' }
      });
      if (regularUserCount >= MAX_REGULAR_USERS) {
        return res.status(403).json({
          success: false,
          message: 'Batas maksimal 3 user terdaftar sudah tercapai'
        });
      }
    }

    const existingUser = await prisma.user.findFirst({
      where: {
        OR: [
          { username },
          ...(normalizedEmail ? [{ email: normalizedEmail }] : [])
        ]
      }
    });

    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: 'Username atau email sudah terdaftar'
      });
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    const newUser = await prisma.user.create({
      data: {
        username,
        email: normalizedEmail,
        role: assignedRole,
        passwordHash,
        name,
        phoneNumber
      }
    });

    res.status(201).json({
      success: true,
      message: 'Registrasi berhasil',
      data: {
        id: newUser.id,
        username: newUser.username,
        email: newUser.email,
        role: newUser.role
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.login = async (req, res) => {
  try {
    const { identifier, email, username, password } = req.body;
    const loginKey = String(identifier || email || username || '').trim();

    if (!loginKey || !password) {
      return res.status(400).json({
        success: false,
        message: 'Username/email dan password wajib diisi'
      });
    }

    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { username: loginKey },
          { email: loginKey.toLowerCase() }
        ]
      }
    });

    if (!user) {
      return res.status(400).json({
        success: false,
        message: 'Username/email atau password salah'
      });
    }

    const validPassword = await bcrypt.compare(password, user.passwordHash);
    if (!validPassword) {
      return res.status(400).json({
        success: false,
        message: 'Username/email atau password salah'
      });
    }

    const effectiveRole = resolveRole(user.email, user.role);

    const token = jwt.sign(
      {
        userId: user.id,
        username: user.username,
        email: user.email,
        role: effectiveRole
      },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    res.status(200).json({
      success: true,
      token,
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        name: user.name,
        role: effectiveRole
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.changePassword = async (req, res) => {
  try {
    const { oldPassword, newPassword } = req.body;
    const userId = req.user.userId;

    const user = await prisma.user.findUnique({
      where: { id: userId }
    });

    if (!user) {
      return res.status(404).json({ success: false, message: 'User tidak ditemukan' });
    }

    const isMatch = await bcrypt.compare(oldPassword, user.passwordHash);
    if (!isMatch) {
      return res.status(400).json({ success: false, message: 'Password lama tidak sesuai' });
    }

    const salt = await bcrypt.genSalt(10);
    const newPasswordHash = await bcrypt.hash(newPassword, salt);

    await prisma.user.update({
      where: { id: userId },
      data: { passwordHash: newPasswordHash }
    });

    res.status(200).json({ success: true, message: 'Password berhasil diperbarui' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

exports.forgotPassword = async (req, res) => {
  try {
    const normalizedEmail = String(req.body.email || '').trim().toLowerCase();

    if (!normalizedEmail) {
      return res.status(400).json({
        success: false,
        message: 'Email wajib diisi'
      });
    }

    const genericResponse = {
      success: true,
      message: 'Jika email terdaftar, instruksi reset kata sandi telah dikirim.'
    };

    const user = await prisma.user.findFirst({
      where: { email: normalizedEmail }
    });

    if (!user) {
      return res.status(200).json(genericResponse);
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const resetTokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const resetTokenExpiry = new Date(Date.now() + RESET_TOKEN_TTL_MS);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        resetTokenHash,
        resetTokenExpiry
      }
    });

    const resetUrl = `${FRONTEND_URL.replace(/\/+$/, '')}/?resetToken=${rawToken}`;
    await sendResetPasswordEmail({ to: user.email, resetUrl });

    return res.status(200).json(genericResponse);
  } catch (error) {
    console.error('forgotPassword error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal memproses permintaan reset kata sandi'
    });
  }
};

exports.resetPassword = async (req, res) => {
  try {
    const { token, newPassword } = req.body;

    if (!token || !newPassword || String(newPassword).length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Token dan kata sandi baru (minimal 6 karakter) wajib diisi'
      });
    }

    const resetTokenHash = crypto
      .createHash('sha256')
      .update(String(token).trim())
      .digest('hex');

    const user = await prisma.user.findFirst({
      where: {
        resetTokenHash,
        resetTokenExpiry: { gt: new Date() }
      }
    });

    if (!user) {
      return res.status(400).json({
        success: false,
        message: 'Token tidak valid atau sudah kedaluwarsa'
      });
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(String(newPassword), salt);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        resetTokenHash: null,
        resetTokenExpiry: null
      }
    });

    return res.status(200).json({
      success: true,
      message: 'Kata sandi berhasil direset. Silakan masuk.'
    });
  } catch (error) {
    console.error('resetPassword error:', error);
    return res.status(500).json({
      success: false,
      message: 'Gagal mereset kata sandi'
    });
  }
};