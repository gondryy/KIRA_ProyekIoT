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
const fuzzyRoutes = require('./routes/fuzzyRoutes');

const app = express();
app.set('trust proxy', 1);

// Middleware
const allowedOrigins = [
  'https://kiradashboard-sigma.vercel.app',
  'http://localhost:5173',
  'http://localhost:3000',
];

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS'));
      }
    },
  })
);
app.use(express.json());

// Register API Routes
app.use('/api/logs', logRoutes);
app.use('/api/schedules', scheduleRoutes);
app.use('/api/users', userRoutes);
app.use('/api/fuzzy', fuzzyRoutes);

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