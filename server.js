const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcrypt');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'db.json');
const SALT_ROUNDS = 10;

const INITIAL_DB = {
  users: [
    {
      id: 1,
      email: 'student@school.edu',
      password: 'student123',
      name: 'Jordan Smith',
      grade: '11th Grade'
    }
  ],
  plans: [
    {
      userId: 1,
      subjects: ['Math', 'Physics', 'Chemistry'],
      examDate: '2026-05-07'
    }
  ],
  tasks: [],
  sessions: []
};

function ensureDBFile() {
  if (!fs.existsSync(DB_PATH)) {
    fs.writeFileSync(DB_PATH, JSON.stringify(INITIAL_DB, null, 2), 'utf8');
  }
}

ensureDBFile();

app.use(express.json());
app.use(express.static(__dirname));

function readDB() {
  try {
    return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
  } catch (error) {
    fs.writeFileSync(DB_PATH, JSON.stringify(INITIAL_DB, null, 2), 'utf8');
    return JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
  }
}

function writeDB(data) {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2), 'utf8');
}

function createSession(userId) {
  const db = readDB();
  const token = crypto.randomBytes(24).toString('hex');
  db.sessions.push({ token, userId, createdAt: new Date().toISOString() });
  writeDB(db);
  return token;
}

function getUserByToken(token) {
  if (!token) return null;
  const db = readDB();
  const session = db.sessions.find(session => session.token === token);
  if (!session) return null;
  return db.users.find(user => user.id === session.userId) || null;
}

function getPlanForUser(userId) {
  const db = readDB();
  return db.plans.find(plan => plan.userId === userId);
}

function getTasksForUser(userId) {
  const db = readDB();
  return db.tasks.filter(task => task.userId === userId);
}

function saveUserTasks(userId, tasks) {
  const db = readDB();
  db.tasks = db.tasks.filter(task => task.userId !== userId).concat(tasks.map(task => ({ ...task, userId })));
  writeDB(db);
}

function isHashedPassword(password) {
  return typeof password === 'string' && /^\$2[aby]\$/.test(password);
}

function findUserByEmail(email) {
  const db = readDB();
  return db.users.find(user => user.email === email);
}

function generateTasks(subjects) {
  return subjects.slice(0, 5).map((subject, index) => ({
    id: `task-${index}`,
    subject,
    title: `Review ${subject} core concepts`,
    due: `${index + 1} day${index === 0 ? '' : 's'}`,
    completed: false,
    day: (index + 1).toString() // Add day field for plan.html
  }));
}

app.post('/api/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Missing email or password' });
  }

  const db = readDB();
  const user = db.users.find(u => u.email === email);
  if (!user) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  const isHashed = isHashedPassword(user.password);
  const validPassword = isHashed
    ? await bcrypt.compare(password, user.password)
    : user.password === password;

  if (!validPassword) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  if (!isHashed) {
    user.password = await bcrypt.hash(password, SALT_ROUNDS);
    writeDB(db);
  }

  const token = createSession(user.id);
  res.json({ token, user: { id: user.id, name: user.name, grade: user.grade, email: user.email } });
});

app.post('/api/register', async (req, res) => {
  const { name, email, password, grade } = req.body || {};
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'Name, email, and password are required' });
  }

  const db = readDB();
  if (db.users.some(user => user.email === email)) {
    return res.status(409).json({ error: 'A user with this email already exists' });
  }

  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
  const nextId = db.users.reduce((maxId, user) => Math.max(maxId, user.id), 0) + 1;
  const newUser = { id: nextId, name, email, password: passwordHash, grade: grade || 'Student' };
  db.users.push(newUser);
  writeDB(db);

  const token = createSession(newUser.id);
  res.json({ token, user: { id: newUser.id, name: newUser.name, grade: newUser.grade, email: newUser.email } });
});

app.post('/api/tasks/add', (req, res) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.replace('Bearer ', '').trim();
  const user = getUserByToken(token);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { title, subject, due } = req.body || {};
  if (!title || !subject || !due) {
    return res.status(400).json({ error: 'Task title, subject, and due date are required' });
  }

  const db = readDB();
  const newTask = {
    id: `task-${Date.now()}`,
    userId: user.id,
    subject,
    title,
    due,
    completed: false
  };

  db.tasks.push(newTask);
  writeDB(db);
  res.json({ task: newTask });
});

app.post('/api/plans/create', (req, res) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.replace('Bearer ', '').trim();
  const user = getUserByToken(token);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { subjects, examDate } = req.body || {};
  if (!subjects || !examDate) {
    return res.status(400).json({ error: 'Subjects and exam date are required' });
  }

  const db = readDB();
  // Remove existing plan for user
  db.plans = db.plans.filter(plan => plan.userId !== user.id);

  // Calculate duration in days from today to exam date
  const today = new Date();
  const exam = new Date(examDate);
  const duration = Math.max(1, Math.ceil((exam - today) / (1000 * 60 * 60 * 24)));

  // Add new plan
  const newPlan = {
    userId: user.id,
    subjects: Array.isArray(subjects) ? subjects : subjects.split(',').map(s => s.trim()).filter(s => s),
    examDate,
    duration,
    createdAt: new Date().toISOString()
  };

  db.plans.push(newPlan);
  writeDB(db);

  // Generate initial tasks
  const tasks = generateTasks(newPlan.subjects);
  saveUserTasks(user.id, tasks);

  res.json({ plan: newPlan, tasks });
});

app.get('/api/dashboard', (req, res) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.replace('Bearer ', '').trim();
  const user = getUserByToken(token);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const plan = getPlanForUser(user.id) || { subjects: ['Math', 'Physics', 'Chemistry'], examDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0] };
  const tasks = getTasksForUser(user.id);
  const taskList = tasks.length ? tasks : generateTasks(plan.subjects);
  if (!tasks.length) {
    saveUserTasks(user.id, taskList);
  }

  res.json({ user: { id: user.id, name: user.name, grade: user.grade, email: user.email }, plan, tasks: taskList });
});

app.post('/api/tasks/toggle', (req, res) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.replace('Bearer ', '').trim();
  const user = getUserByToken(token);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const { taskId } = req.body || {};
  if (!taskId) {
    return res.status(400).json({ error: 'Missing taskId' });
  }

  const db = readDB();
  const userTasks = db.tasks.filter(task => task.userId === user.id);
  const updatedTasks = userTasks.map(task => {
    if (task.id !== taskId) return task;
    return { ...task, completed: !task.completed };
  });
  saveUserTasks(user.id, updatedTasks);

  res.json({ tasks: updatedTasks });
});

app.post('/api/logout', (req, res) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.replace('Bearer ', '').trim();
  const db = readDB();
  db.sessions = db.sessions.filter(session => session.token !== token);
  writeDB(db);
  res.json({ success: true });
});

app.use((req, res) => {
  res.status(404).send('Not found');
});

app.listen(PORT, () => {
  console.log(`Study planner backend running at http://localhost:${PORT}`);
});
