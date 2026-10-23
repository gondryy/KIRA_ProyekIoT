const crypto = require('crypto');
if (!globalThis.crypto) {
  globalThis.crypto = crypto;
}

require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

// Import Routes
const logRoutes = require('./routes/logRoutes');
const scheduleRoutes = require('./routes/scheduleRoutes');
const userRoutes = require('./routes/userRoutes');

const app = express();

// Middleware
app.use(cors());
app.use(express.json());

// Register API Routes
app.use('/api/logs', logRoutes);
app.use('/api/schedules', scheduleRoutes);
app.use('/api/users', userRoutes);

// Database Connection
mongoose.connect(process.env.MONGODB_URI)
  .then(() => console.log('✅ Connected to MongoDB Atlas Database'))
  .catch((err) => console.error('❌ MongoDB Connection Error:', err));

// Root Endpoint Test
app.get('/', (req, res) => {
  res.json({ message: 'Automatic Chicken Feeder API is Running' });
});

// Start Server
const PORT = process.env.PORT || 5000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Server running on http://172.20.10.8:${PORT}`);
});