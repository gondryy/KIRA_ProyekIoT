const mongoose = require('mongoose');

// Sub-document schema untuk Bounding Box AI
const boundingBoxSchema = new mongoose.Schema({
  x: Number,
  y: Number,
  width: Number,
  height: Number,
  label: String
}, { _id: false });

// Sub-document schema untuk Feedback Peternak
const feedbackSchema = new mongoose.Schema({
  correctedLabel: String,
  userNotes: String,
  feedbackDate: { type: Date, default: Date.now }
}, { _id: false });

// Main Log Schema (Polymorphic Pattern)
const logSchema = new mongoose.Schema({
  logType: { 
    type: String, 
    required: true, 
    enum: ['TELEMETRY', 'ML_ANALYSIS'] 
  },
  timestamp: { type: Date, default: Date.now },
  
  // Field khusus Telemetry Sensor (Volume/Jarak)
  distanceCm: Number,
  remainingPct: Number,

  // Field khusus Machine Learning Vision
  imageUrl: String,
  behaviorClass: String,
  confidence: Number,
  boundingBoxes: [boundingBoxSchema], // Array of embedded sub-documents
  feedback: feedbackSchema            // Single embedded sub-document
}, { timestamps: true });

module.exports = mongoose.model('Log', logSchema);