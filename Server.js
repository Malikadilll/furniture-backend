const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const { CloudinaryStorage } = require('multer-storage-cloudinary');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
require('dotenv').config(); // Load env vars if testing locally

const app = express();
app.use(cors());
app.use(express.json());

// --- ENV VARIABLES (Set these in Render Dashboard) ---
const PORT = process.env.PORT || 5000;
const MONGO_URI = process.env.MONGO_URI; 
const JWT_SECRET = process.env.JWT_SECRET;

// CLOUDINARY CONFIG
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

// DB Connection
mongoose.connect(MONGO_URI)
  .then(() => console.log("✅ MongoDB Connected"))
  .catch(err => console.error("❌ DB Error:", err));

// --- SCHEMAS ---
const userSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  role: { type: String, default: 'user' },
  cart: [
    {
      product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' }, // Changed 'productId' to 'product' to match population standard
      quantity: { type: Number, default: 1 },
      price: Number
    }
  ]
});
const User = mongoose.model('User', userSchema);

const productSchema = new mongoose.Schema({
  name: String,
  price: Number,
  description: String,
  category: String,
  imageUrl: String, 
  modelUrl: String  
});
const Product = mongoose.model('Product', productSchema);

// Order Schema (For Checkout)
const orderSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  items: [
    {
      product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
      quantity: Number,
      price: Number
    }
  ],
  totalAmount: Number,
  createdAt: { type: Date, default: Date.now }
});
const Order = mongoose.model('Order', orderSchema);


// --- MIDDLEWARE ---
const verifyToken = (req, res, next) => {
  const token = req.headers['authorization'];
  if (!token) return res.status(403).json({ error: "No token provided" });

  try {
    const cleanToken = token.startsWith("Bearer ") ? token.slice(7, token.length) : token;
    const decoded = jwt.verify(cleanToken, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: "Invalid Token" });
  }
};

// --- ROUTES ---

// Signup
app.post('/api/signup', async (req, res) => {
  try {
    const { username, password } = req.body;
    const existingUser = await User.findOne({ username });
    if (existingUser) return res.status(400).json({ error: "Username taken" });

    const hashedPassword = await bcrypt.hash(password, 10);
    const newUser = new User({ username, password: hashedPassword, role: 'user', cart: [] });

    await newUser.save();
    res.json({ message: "Signup successful!" });
  } catch (err) {
    res.status(500).json({ error: "Error creating user" });
  }
});

// Login
app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const user = await User.findOne({ username });
    if (!user) return res.status(400).json({ error: "User not found" });

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ error: "Invalid password" });

    const token = jwt.sign({ id: user._id, role: user.role }, JWT_SECRET, { expiresIn: '1d' });
    
    // Send back crucial user info
    res.json({ 
        token, 
        user: { 
            name: user.username, 
            role: user.role 
        } 
    });
  } catch (err) {
    res.status(500).json({ error: "Login failed" });
  }
});

// Create Order (Checkout)
app.post('/api/orders', verifyToken, async (req, res) => {
  try {
    const { items, totalAmount } = req.body;
    const newOrder = new Order({
      user: req.user.id,
      items,
      totalAmount
    });
    await newOrder.save();
    res.status(201).json(newOrder);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Get Products
app.get('/api/products', async (req, res) => {
  const products = await Product.find();
  res.json(products);
});

// Multer & Upload
const storage = new CloudinaryStorage({
  cloudinary: cloudinary,
  params: { folder: 'ar-furniture', resource_type: 'auto', allowed_formats: ['jpg', 'png', 'glb'] },
});
const upload = multer({ storage: storage });

app.post('/api/products', verifyToken, upload.fields([{ name: 'image' }, { name: 'model' }]), async (req, res) => {
  try {
    // Admin Check
    if (req.user.role !== 'admin') return res.status(403).json({ error: "Admins only" });

    const { name, price, description, category } = req.body;
    const newProduct = new Product({
      name, price, description, category,
      imageUrl: req.files['image'][0].path, 
      modelUrl: req.files['model'][0].path
    });
    await newProduct.save();
    res.json(newProduct);
  } catch (error) {
    res.status(500).json({ message: "Upload failed: " + error.message });
  }
});

// Delete Product
app.delete('/api/products/:id', verifyToken, async (req, res) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ error: "Admins only" });
    await Product.findByIdAndDelete(req.params.id);
    res.json({ message: "Deleted" });
  } catch (err) {
    res.status(500).json({ error: "Delete failed" });
  }
});

// --- CRITICAL: Listen on Dynamic PORT ---
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));