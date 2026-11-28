'use strict';

require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = Number(process.env.PORT || 3000);
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  console.error('Set JWT_SECRET to a random secret of at least 32 characters.');
  process.exit(1);
}

const dataDir = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(dataDir, {recursive:true});
const db = new Database(path.join(dataDir, 'fragx-faceit.sqlite'));
db.pragma('journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nick TEXT NOT NULL COLLATE NOCASE UNIQUE,
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    country TEXT NOT NULL DEFAULT 'Україна',
    state_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_users_created ON users(created_at);
`);

app.disable('x-powered-by');
app.use(helmet({contentSecurityPolicy:false}));
app.use(express.json({limit:'1mb'}));
app.use('/api/auth', rateLimit({windowMs:15*60*1000, limit:30, standardHeaders:true, legacyHeaders:false}));

function cleanState(value) {
  const s = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const allowed = {};
  // Persist Faceit profile/game progression, never credentials or client session data.
  for (const key of ['country','level','elo','game','avatar','fr','set','hist','last','xp','cl','tj','coins','team','pt','match','used','season','stats','daily','shop','tm']) {
    if (Object.prototype.hasOwnProperty.call(s,key)) allowed[key] = s[key];
  }
  allowed.v2 = 1;
  return allowed;
}
function publicUser(row) {
  let state = {};
  try { state = JSON.parse(row.state_json || '{}'); } catch {}
  return {
    id: row.id, nick: row.nick, mail: row.email, country: row.country,
    state: cleanState(state), createdAt: row.created_at
  };
}
function auth(req,res,next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const row = db.prepare('SELECT * FROM users WHERE id=?').get(payload.sub);
    if (!row) return res.status(401).json({error:'Session expired. Please log in again.'});
    req.user = row;
    next();
  } catch {
    return res.status(401).json({error:'Please log in to continue.'});
  }
}
function issue(row) {
  return jwt.sign({sub:row.id}, JWT_SECRET, {expiresIn:'30d', issuer:'fragx-faceit'});
}

app.get('/api/health', (req,res) => res.json({ok:true,service:'FragX Faceit API'}));

app.post('/api/auth/register', async (req,res) => {
  const nick = String(req.body?.nick || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const country = String(req.body?.country || 'Україна').slice(0,40);
  if (!/^[\p{L}0-9_-]{3,16}$/u.test(nick)) return res.status(400).json({error:'Нікнейм: 3–16 символів, літери, цифри, _ або -.'});
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return res.status(400).json({error:'Введи коректний e-mail.'});
  if (password.length < 8 || password.length > 128) return res.status(400).json({error:'Пароль має містити 8–128 символів.'});
  const hash = await bcrypt.hash(password, 12);
  const state = {v2:1,country,level:1,elo:0,game:null,avatar:null,xp:0,coins:0,fr:[],hist:[],tj:[]};
  try {
    const result = db.prepare('INSERT INTO users(nick,email,password_hash,country,state_json) VALUES(?,?,?,?,?)')
      .run(nick,email,hash,country,JSON.stringify(state));
    const row = db.prepare('SELECT * FROM users WHERE id=?').get(result.lastInsertRowid);
    return res.status(201).json({token:issue(row),user:publicUser(row),state});
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) return res.status(409).json({error:'Такий нікнейм або e-mail уже зареєстровано.'});
    console.error(e); return res.status(500).json({error:'Не вдалося створити акаунт.'});
  }
});

app.post('/api/auth/login', async (req,res) => {
  const identifier = String(req.body?.identifier || '').trim();
  const password = String(req.body?.password || '');
  const row = db.prepare('SELECT * FROM users WHERE nick=? COLLATE NOCASE OR email=? COLLATE NOCASE').get(identifier,identifier);
  if (!row || !(await bcrypt.compare(password,row.password_hash))) return res.status(401).json({error:'Невірний нікнейм, e-mail або пароль.'});
  let state = {}; try { state = JSON.parse(row.state_json || '{}'); } catch {}
  return res.json({token:issue(row),user:publicUser(row),state:cleanState(state)});
});

app.get('/api/auth/me', auth, (req,res) => {
  let state = {}; try { state = JSON.parse(req.user.state_json || '{}'); } catch {}
  res.json({user:publicUser(req.user),state:cleanState(state)});
});

app.get('/api/state', auth, (req,res) => {
  let state = {}; try { state = JSON.parse(req.user.state_json || '{}'); } catch {}
  res.json({state:cleanState(state)});
});
app.put('/api/state', auth, (req,res) => {
  const state = cleanState(req.body?.state);
  const country = String(state.country || req.user.country).slice(0,40);
  db.prepare('UPDATE users SET state_json=?, country=? WHERE id=?')
    .run(JSON.stringify(state),country,req.user.id);
  res.json({ok:true});
});

app.get('/api/leaderboard', (req,res) => {
  const rows = db.prepare('SELECT id,nick,email,country,state_json,created_at FROM users').all();
  const users = rows.map(r => {
    let s={}; try{s=JSON.parse(r.state_json||'{}')}catch{}
    return {id:r.id,nick:r.nick,country:r.country,elo:Number(s.elo)||0,level:Number(s.level)||1,game:s.game||null};
  }).sort((a,b)=>b.elo-a.elo).slice(0,100);
  res.json({users});
});

app.use(express.static(path.join(__dirname,'public')));
app.get('*', (req,res) => res.sendFile(path.join(__dirname,'public','FragX_Faceit.html')));

app.use((err,req,res,next) => {
  console.error(err);
  res.status(500).json({error:'Internal server error'});
});

app.listen(PORT, () => console.log(`FragX Faceit listening on ${PORT}`));
