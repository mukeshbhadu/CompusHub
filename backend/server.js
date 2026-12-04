/* CampusHub backend: Node.js + Express + MongoDB (Mongoose)
   Features: Register/Login (JWT), Profile, Tasks, Notes, Attendance, Timetable */
require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const path = require('path');
const { z } = require('zod');

const { MONGO_URI, JWT_SECRET, PORT = 3000, CLIENT_ORIGIN = '*', ADMIN_EMAIL = '' } = process.env;
const ADMIN = ADMIN_EMAIL.trim().toLowerCase();
if (!MONGO_URI || !JWT_SECRET) {
  console.error('Missing MONGO_URI or JWT_SECRET. Create a .env file (see .env.example).');
  process.exit(1);
}

const app = express();
app.use(helmet({
  contentSecurityPolicy: { directives: { ...helmet.contentSecurityPolicy.getDefaultDirectives(), 'upgrade-insecure-requests': null } }
}));
app.use(cors(CLIENT_ORIGIN === '*' ? {} : { origin: CLIENT_ORIGIN.split(',') }));
app.use(express.json({ limit: '100kb' }));

/* ---------- Database models ---------- */
// _id ko id bana dete hain taaki frontend me t.id hi chale
function cleanJSON(schema) {
  schema.set('toJSON', {
    transform: (doc, ret) => { ret.id = ret._id; delete ret._id; delete ret.__v; delete ret.user; delete ret.password; return ret; }
  });
}
const mk = (name, fields) => {
  const s = new mongoose.Schema(fields, { timestamps: true });
  cleanJSON(s);
  return mongoose.model(name, s);
};
const owner = { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true };

const User = mk('User', {
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true },
  course: { type: String, default: '' },
  year: { type: String, default: '1st' },
   role: { type: String, enum: ['user', 'admin'], default: 'user' }
});
const Task = mk('Task', { user: owner, text: String, due: { type: String, default: '' }, done: { type: Boolean, default: false } });
const Note = mk('Note', { user: owner, title: String, body: { type: String, default: '' } });
const Subject = mk('Subject', { user: owner, name: String, p: { type: Number, default: 0 }, t: { type: Number, default: 0 } });
const Klass = mk('Klass', { user: owner, day: String, time: String, sub: String });

/* ---------- Helpers ---------- */
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const sign = u => jwt.sign({ id: u._id, name: u.name }, JWT_SECRET, { expiresIn: '7d' });

function auth(req, res, next) {
  try {
    req.user = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), JWT_SECRET);
    next();
  } catch { res.status(401).json({ error: 'Please log in again' }); }
}
const validate = schema => (req, res, next) => {
  const r = schema.safeParse(req.body);
  if (!r.success) return res.status(400).json({ error: r.error.issues[0].message });
  req.body = r.data; next();
};
const validId = (req, res, next) =>
  mongoose.isValidObjectId(req.params.id) ? next() : res.status(400).json({ error: 'Invalid id' });

/* ---------- Validation rules ---------- */
const text = (label, max = 200) => z.string().trim().min(1, label + ' is required').max(max, label + ' is too long');
const schemas = {
  register: z.object({ name: text('Name', 60).min(2, 'Name must be at least 2 letters'),
    email: z.string().trim().email('Enter a valid email'), password: z.string().min(6, 'Password must be at least 6 characters').max(100) }),
  login: z.object({ email: z.string().trim().email('Enter a valid email'), password: z.string().min(1, 'Password is required') }),
  profile: z.object({ name: text('Name', 60), email: z.string().trim().email('Enter a valid email'),
    course: z.string().trim().max(80), year: z.enum(['1st', '2nd', '3rd', '4th']) }).partial(),
  task: z.object({ text: text('Task'), due: z.string().max(10).optional(), done: z.boolean().optional() }),
  note: z.object({ title: text('Title', 100), body: z.string().max(5000).optional() }),
  subject: z.object({ name: text('Subject', 60), p: z.number().int().min(0).optional(), t: z.number().int().min(0).optional() }),
  klass: z.object({ day: z.enum(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']), time: z.string().regex(/^\d{2}:\d{2}$/, 'Time must look like 09:30'), sub: text('Subject / room', 80) })
};

/* ---------- Auth routes ---------- */
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, message: { error: 'Too many attempts. Try again in a few minutes.' } });

app.get('/api/health', (req, res) => res.json({ ok: true }));

app.post('/api/register', authLimiter, validate(schemas.register), wrap(async (req, res) => {
  const { name, email, password } = req.body;
  try {
    const role = ADMIN && email.toLowerCase() === ADMIN ? 'admin' : 'user';
    const u = await User.create({ name, email, role, password: await bcrypt.hash(password, 10) });
    res.status(201).json({ token: sign(u), user: u });
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ error: 'This email is already registered' });
    throw e;
  }
}));

app.post('/api/login', authLimiter, validate(schemas.login), wrap(async (req, res) => {
  const u = await User.findOne({ email: req.body.email.toLowerCase() });
  if (!u || !(await bcrypt.compare(req.body.password, u.password)))
    return res.status(401).json({ error: 'Wrong email or password' });
  res.json({ token: sign(u), user: u });
}));

/* ---------- Profile ---------- */
app.get('/api/me', auth, wrap(async (req, res) => {
  const u = await User.findById(req.user.id);
  u ? res.json(u) : res.status(404).json({ error: 'User not found' });
}));

app.put('/api/me', auth, validate(schemas.profile), wrap(async (req, res) => {
  try {
    const u = await User.findByIdAndUpdate(req.user.id, req.body, { new: true });
    res.json(u);
  } catch (e) {
    if (e.code === 11000) return res.status(409).json({ error: 'This email is already in use' });
    throw e;
  }
}));

/* ---------- CRUD for tasks, notes, subjects, timetable ----------
   Har route me user ki id check hoti hai, isliye ek student doosre ka data nahi dekh sakta. */
function crud(path, Model, schema) {
  const r = express.Router();
  r.use(auth);
  r.get('/', wrap(async (req, res) => res.json(await Model.find({ user: req.user.id }).sort({ createdAt: -1 }))));
  r.post('/', validate(schema), wrap(async (req, res) =>
    res.status(201).json(await Model.create({ ...req.body, user: req.user.id }))));
  r.put('/:id', validId, validate(schema.partial()), wrap(async (req, res) => {
    const doc = await Model.findOneAndUpdate({ _id: req.params.id, user: req.user.id }, req.body, { new: true });
    doc ? res.json(doc) : res.status(404).json({ error: 'Not found' });
  }));
  r.delete('/:id', validId, wrap(async (req, res) => {
    const out = await Model.deleteOne({ _id: req.params.id, user: req.user.id });
    out.deletedCount ? res.json({ ok: true }) : res.status(404).json({ error: 'Not found' });
  }));
  app.use('/api/' + path, r);
}
crud('tasks', Task, schemas.task);
crud('notes', Note, schemas.note);
crud('subjects', Subject, schemas.subject);
crud('timetable', Klass, schemas.klass);

/* ---------- Frontend serve ---------- */
app.use(express.static(path.join(__dirname, '..', 'frontend')));

/* ---------- ADMIN PANEL routes ---------- */
// Role hamesha database se check hota hai, isliye admin hatate hi access band ho jata hai
const adminOnly = wrap(async (req, res, next) => {
  const u = await User.findById(req.user.id).select('role');
  if (!u || u.role !== 'admin') return res.status(403).json({ error: 'Admins only' });
  next();
});
const admin = express.Router();
admin.use(auth, adminOnly);

admin.get('/stats', wrap(async (req, res) => {
  const week = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [users, admins, newUsers, tasks, doneTasks, notes, subjects, classes] = await Promise.all([
    User.countDocuments(), User.countDocuments({ role: 'admin' }), User.countDocuments({ createdAt: { $gte: week } }),
    Task.countDocuments(), Task.countDocuments({ done: true }), Note.countDocuments(), Subject.countDocuments(), Klass.countDocuments()
  ]);
  res.json({ users, admins, newUsers, tasks, doneTasks, notes, subjects, classes });
}));

admin.get('/users', wrap(async (req, res) => {
  const count = M => M.aggregate([{ $group: { _id: '$user', n: { $sum: 1 } } }])
    .then(rows => Object.fromEntries(rows.map(r => [String(r._id), r.n])));
  const [users, tasks, notes] = await Promise.all([User.find().sort({ createdAt: -1 }), count(Task), count(Note)]);
  res.json(users.map(u => ({ ...u.toJSON(), tasks: tasks[u.id] || 0, notes: notes[u.id] || 0 })));
}));

admin.put('/users/:id', validId, validate(z.object({ role: z.enum(['user', 'admin']) })), wrap(async (req, res) => {
  if (req.params.id === req.user.id) return res.status(400).json({ error: 'You cannot change your own role' });
  const u = await User.findByIdAndUpdate(req.params.id, { role: req.body.role }, { new: true });
  u ? res.json(u) : res.status(404).json({ error: 'User not found' });
}));

admin.delete('/users/:id', validId, wrap(async (req, res) => {
  if (req.params.id === req.user.id) return res.status(400).json({ error: 'You cannot delete your own account here' });
  const out = await User.deleteOne({ _id: req.params.id });
  if (!out.deletedCount) return res.status(404).json({ error: 'User not found' });
  await Promise.all([Task, Note, Subject, Klass].map(M => M.deleteMany({ user: req.params.id })));
  res.json({ ok: true });
}));
app.use('/api/admin', admin);

/* ---------- Errors ---------- */
app.use('/api', (req, res) => res.status(404).json({ error: 'Route not found' }));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the sever'});
});

/* ---------- Start ---------- */
      mongoose.connect(MONGO_URI)
  .then(async () => {
    console.log('MongoDB connected');
    // ADMIN_EMAIL wale user ko admin bana do (pehla admin yahin se banta hai)
    if (ADMIN) await User.updateOne({ email: ADMIN }, { role: 'admin' });
    app.listen(PORT, () => console.log('CampusHub API running on http://localhost:' + PORT));
  })
  .catch(err => { console.error('MongoDB connection failed:', err.message); process.exit(1); });