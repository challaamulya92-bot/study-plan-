const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const url = require('url');

const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'db.json');

// Simple in-memory database for testing
let db = {
  users: [
    {
      id: 1,
      email: 'student@school.edu',
      password: 'student123', // Plain text for testing
      name: 'Jordan Smith',
      grade: '11th Grade'
    },
    {
      id: 2,
      email: 'challa.129948@marwadiuniversity.ac.in',
      password: 'student123', // Plain text for testing
      name: 'Challa Student',
      grade: 'Student'
    }
  ],
  plans: [],
  tasks: [],
  sessions: []
};

// Load database
function loadDB() {
  try {
    if (fs.existsSync(DB_PATH)) {
      db = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
    }
  } catch (error) {
    console.log('Using default database');
  }
}

// Save database
function saveDB() {
  try {
    fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf8');
  } catch (error) {
    console.log('Error saving database');
  }
}

loadDB();

// Create session token
function createSession(userId) {
  const token = crypto.randomBytes(24).toString('hex');
  db.sessions.push({ token, userId, createdAt: new Date().toISOString() });
  saveDB();
  return token;
}

// Get user by token
function getUserByToken(token) {
  if (!token) return null;
  const session = db.sessions.find(session => session.token === token);
  if (!session) return null;
  return db.users.find(user => user.id === session.userId) || null;
}

// Get plan for user
function getPlanForUser(userId) {
  return db.plans.find(plan => plan.userId === userId) || {
    subjects: ['Math', 'Physics', 'Chemistry'],
    examDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
  };
}

// Get tasks for user
function getTasksForUser(userId) {
  return db.tasks.filter(task => task.userId === userId) || [];
}

// Generate default tasks
function generateTasks(subjects) {
  return subjects.slice(0, 5).map((subject, index) => ({
    id: `task-${index}`,
    subject,
    title: `Review ${subject} core concepts`,
    due: `${index + 1} day${index === 0 ? '' : 's'}`,
    completed: false,
    day: (index + 1).toString()
  }));
}

// Parse JSON body
function parseBody(req, callback) {
  let body = '';
  req.on('data', chunk => {
    body += chunk.toString();
  });
  req.on('end', () => {
    try {
      callback(JSON.parse(body));
    } catch (error) {
      callback({});
    }
  });
}

// Handle requests
const server = http.createServer((req, res) => {
  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;

  // CORS headers
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }

  // Serve static files
  if (pathname === '/' || pathname.endsWith('.html') || pathname.endsWith('.css') || pathname.endsWith('.js')) {
    let filePath = pathname === '/' ? '/index.html' : pathname;
    filePath = path.join(__dirname, filePath);

    if (fs.existsSync(filePath)) {
      const ext = path.extname(filePath);
      const contentType = {
        '.html': 'text/html',
        '.css': 'text/css',
        '.js': 'application/javascript'
      }[ext] || 'text/plain';

      res.writeHead(200, { 'Content-Type': contentType });
      res.end(fs.readFileSync(filePath));
      return;
    }
  }

  // API routes
  if (pathname === '/api/login' && req.method === 'POST') {
    parseBody(req, (body) => {
      const { email, password } = body;
      const user = db.users.find(u => u.email === email);

      if (!user || user.password !== password) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid credentials' }));
        return;
      }

      const token = createSession(user.id);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        token,
        user: { id: user.id, name: user.name, grade: user.grade, email: user.email }
      }));
    });
    return;
  }

  if (pathname === '/api/register' && req.method === 'POST') {
    parseBody(req, (body) => {
      const { name, email, password } = body;

      if (db.users.some(user => user.email === email)) {
        res.writeHead(409, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'A user with this email already exists' }));
        return;
      }

      const nextId = db.users.reduce((maxId, user) => Math.max(maxId, user.id), 0) + 1;
      const newUser = { id: nextId, name, email, password, grade: 'Student' };
      db.users.push(newUser);
      saveDB();

      const token = createSession(newUser.id);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        token,
        user: { id: newUser.id, name: newUser.name, grade: newUser.grade, email: newUser.email }
      }));
    });
    return;
  }

  if (pathname === '/api/dashboard' && req.method === 'GET') {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.replace('Bearer ', '').trim();
    const user = getUserByToken(token);

    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }

    const plan = getPlanForUser(user.id);
    const tasks = getTasksForUser(user.id);
    const taskList = tasks.length ? tasks : generateTasks(plan.subjects);

    if (!tasks.length) {
      // Save default tasks
      taskList.forEach(task => {
        task.userId = user.id;
        db.tasks.push(task);
      });
      saveDB();
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      user: { id: user.id, name: user.name, grade: user.grade, email: user.email },
      plan,
      tasks: taskList
    }));
    return;
  }

  if (pathname === '/api/plans/create' && req.method === 'POST') {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.replace('Bearer ', '').trim();
    const user = getUserByToken(token);

    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }

    parseBody(req, (body) => {
      const { subjects, examDate } = body;

      // Remove existing plan
      db.plans = db.plans.filter(plan => plan.userId !== user.id);

      // Calculate duration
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
      saveDB();

      // Generate tasks
      const tasks = generateTasks(newPlan.subjects);
      tasks.forEach(task => {
        task.userId = user.id;
        db.tasks.push(task);
      });
      saveDB();

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ plan: newPlan, tasks }));
    });
    return;
  }

  if (pathname === '/api/tasks/toggle' && req.method === 'POST') {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.replace('Bearer ', '').trim();
    const user = getUserByToken(token);

    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }

    parseBody(req, (body) => {
      const { taskId } = body;
      const userTasks = db.tasks.filter(task => task.userId === user.id);
      const updatedTasks = userTasks.map(task => {
        if (task.id !== taskId) return task;
        return { ...task, completed: !task.completed };
      });

      // Update tasks
      db.tasks = db.tasks.filter(task => task.userId !== user.id).concat(updatedTasks);
      saveDB();

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ tasks: updatedTasks }));
    });
    return;
  }

  if (pathname === '/api/logout' && req.method === 'POST') {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.replace('Bearer ', '').trim();
    db.sessions = db.sessions.filter(session => session.token !== token);
    saveDB();

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: true }));
    return;
  }

  // 404
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
});

server.listen(PORT, () => {
  console.log(`Study planner server running at http://localhost:${PORT}`);
});