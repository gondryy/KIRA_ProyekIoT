const crypto = require('crypto');
if (!globalThis.crypto) {
  globalThis.crypto = crypto;
}

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const prisma = require('./config/prisma'); // Import Prisma client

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

// Connect and verify PostgreSQL via Prisma
prisma.$connect()
  .then(() => console.log('✅ Connected to PostgreSQL Database via Prisma'))
  .catch((err) => console.error('❌ PostgreSQL Connection Error:', err));

// Root Endpoint Test
app.get('/', (req, res) => {
  res.json({ message: 'Automatic Feeder API is Running' });
});

// Start Server
const PORT = process.env.PORT || 5000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
});