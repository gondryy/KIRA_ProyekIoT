const User = require('../models/User');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

// 1. Registrasi Akun Peternak
exports.register = async (req, res) => {
  try {
    const { username, password, name, phoneNumber } = req.body;

    let user = await User.findOne({ username });
    if (user) {
      return res.status(400).json({ success: false, message: 'Username sudah terdaftar' });
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    user = new User({ username, passwordHash, name, phoneNumber });
    await user.save();

    res.status(201).json({ success: true, message: 'Registrasi user berhasil' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// 2. Login User
exports.login = async (req, res) => {
  try {
    const { username, password } = req.body;

    const user = await User.findOne({ username });
    if (!user) {
      return res.status(400).json({ success: false, message: 'Username atau password salah' });
    }

    const validPassword = await bcrypt.compare(password, user.passwordHash);
    if (!validPassword) {
      return res.status(400).json({ success: false, message: 'Username atau password salah' });
    }

    const token = jwt.sign(
      { userId: user._id, username: user.username },
      process.env.JWT_SECRET || 'kira_secret_key_123',
      { expiresIn: '7d' }
    );

    res.status(200).json({
      success: true,
      token,
      user: { id: user._id, username: user.username, name: user.name }
    });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};

// 3. Ganti Password dari Frontend
exports.changePassword = async (req, res) => {
  try {
    const { oldPassword, newPassword } = req.body;
    const userId = req.user.userId;

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User tidak ditemukan' });
    }

    const isMatch = await bcrypt.compare(oldPassword, user.passwordHash);
    if (!isMatch) {
      return res.status(400).json({ success: false, message: 'Password lama tidak sesuai' });
    }

    const salt = await bcrypt.genSalt(10);
    user.passwordHash = await bcrypt.hash(newPassword, salt);
    await user.save();

    res.status(200).json({ success: true, message: 'Password berhasil diperbarui' });
  } catch (error) {
    res.status(500).json({ success: false, error: error.message });
  }
};