// src/routes/fuzzyRoutes.js
const express = require('express');
const router = express.Router();
const fuzzyController = require('../controllers/fuzzyController');
// const auth = require('../middleware/auth'); // Optional: uncomment to require JWT

router.get('/restock-status', fuzzyController.getRestockStatus);

module.exports = router;