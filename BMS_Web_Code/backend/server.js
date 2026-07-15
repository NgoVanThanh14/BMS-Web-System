require('dotenv').config();

const path = require('path');
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const mqtt = require('mqtt');
const mysql = require('mysql2/promise');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = Number(process.env.WEB_PORT || process.env.PORT || 3000);

const DB_CONFIG = {
  host: process.env.DB_HOST || '127.0.0.1',
  user: process.env.DB_USER || 'your_db_user',
  password: process.env.DB_PASS || 'your_db_password',
  database: process.env.DB_NAME || 'bms_db',
  waitForConnections: true,
  connectionLimit: 10
};

const MQTT_CONFIG = {
  host: process.env.MQTT_HOST || '127.0.0.1',
  port: Number(process.env.MQTT_PORT || 1883),
  username: process.env.MQTT_USER || 'your_mqtt_user',
  password: process.env.MQTT_PASS || 'your_mqtt_password'
};

const MQTT_TOPIC_DATA = process.env.MQTT_TOPIC_DATA || 'bms/data';

let db;
let mqttClient;
let latestByDevice = new Map();

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: process.env.SESSION_SECRET || 'change_this_secret_for_submission',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 24 * 60 * 60 * 1000 }
}));

app.use('/dashboard', requireLoginPage, express.static(path.join(__dirname, 'public')));

function requireLoginPage(req, res, next) {
  if (req.session && req.session.user) return next();
  return res.redirect('/login.html');
}

app.get('/login.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'login.html'));
});

function requireApiLogin(req, res, next) {
  if (req.session && req.session.user) {
    req.user = req.session.user;
    return next();
  }
  return res.status(401).json({ ok: false, error: 'Chưa đăng nhập' });
}

function toNum(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeBmsData(data) {
  const deviceId = String(data.device_id || data.deviceId || 'BMS_01').trim();

  return {
    device_id: deviceId,
    pack_v: toNum(data.pack_v ?? data.voltage ?? data.total_voltage, 0),
    current_a: toNum(data.current_a ?? data.current_amp ?? data.current, 0),
    soc: toNum(data.soc, 0),
    temp_c: toNum(data.temp_c ?? data.temperature ?? data.temp_01C / 10, 0),
    cap_remain: toNum(data.cap_remain ?? data.capacity_remain, 0),
    cap_full: toNum(data.cap_full ?? data.capacity_full, 0),
    cycles: toNum(data.cycles, 0),
    delta_mv: toNum(data.delta_mv, 0),
    cell_count: toNum(data.cell_count ?? data.cellCount, 0),
    chg_mos: data.chg_mos ? 1 : 0,
    dsg_mos: data.dsg_mos ? 1 : 0,
    load_level_w: toNum(data.load_level_w, 0),
    load_relay_1: String(data.load_relay_1 || 'OFF'),
    load_relay_2: String(data.load_relay_2 || 'OFF'),
    load_relay_3: String(data.load_relay_3 || 'OFF'),
    load_relay_4: String(data.load_relay_4 || 'OFF'),
    raw_json: data
  };
}

async function saveBmsData(raw) {
  const d = normalizeBmsData(raw);
  latestByDevice.set(d.device_id, Object.assign({}, raw, d));

  await db.query(
    `INSERT INTO bms_data
     (device_id, pack_v, current_a, soc, temp_c, cap_remain, cap_full, cycles, delta_mv, cell_count,
      chg_mos, dsg_mos, load_level_w, load_relay_1, load_relay_2, load_relay_3, load_relay_4, raw_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      d.device_id, d.pack_v, d.current_a, d.soc, d.temp_c, d.cap_remain, d.cap_full, d.cycles, d.delta_mv,
      d.cell_count, d.chg_mos, d.dsg_mos, d.load_level_w, d.load_relay_1, d.load_relay_2, d.load_relay_3,
      d.load_relay_4, JSON.stringify(d.raw_json)
    ]
  );

  return Object.assign({}, raw, d);
}

async function userHasDevice(user, deviceId) {
  if (!user) return false;
  if (user.role === 'admin') return true;

  const [rows] = await db.query(
    `SELECT id FROM devices WHERE user_id = ? AND device_id = ? AND is_active = 1 LIMIT 1`,
    [user.id, deviceId]
  );

  return rows.length > 0;
}

async function getDefaultDeviceForUser(user) {
  if (user.role === 'admin') {
    const [rows] = await db.query(`SELECT device_id FROM devices WHERE is_active = 1 ORDER BY device_id LIMIT 1`);
    return rows[0]?.device_id || null;
  }

  const [rows] = await db.query(
    `SELECT device_id FROM devices WHERE user_id = ? AND is_active = 1 ORDER BY device_id LIMIT 1`,
    [user.id]
  );

  return rows[0]?.device_id || null;
}

function isValidLoadW(loadW) {
  return [0, 250, 500, 750, 1000].includes(Number(loadW));
}

app.post('/api/login', async (req, res) => {
  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');

    const [rows] = await db.query(
      `SELECT id, username, password_hash, role FROM users WHERE username = ? LIMIT 1`,
      [username]
    );

    if (!rows.length) return res.status(401).json({ ok: false, error: 'Sai tài khoản hoặc mật khẩu' });

    const user = rows[0];
    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(401).json({ ok: false, error: 'Sai tài khoản hoặc mật khẩu' });

    req.session.user = { id: user.id, username: user.username, role: user.role };
    return res.json({ ok: true, user: req.session.user });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/api/me', requireApiLogin, (req, res) => {
  res.json({ ok: true, user: req.user });
});

app.get('/api/my-devices', requireApiLogin, async (req, res) => {
  try {
    let rows;

    if (req.user.role === 'admin') {
      [rows] = await db.query(`SELECT device_id, device_name FROM devices WHERE is_active = 1 ORDER BY device_id`);
    } else {
      [rows] = await db.query(
        `SELECT device_id, device_name FROM devices WHERE user_id = ? AND is_active = 1 ORDER BY device_id`,
        [req.user.id]
      );
    }

    res.json({ ok: true, role: req.user.role, devices: rows });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/latest', requireApiLogin, latestHandler);
app.get('/api/bms', requireApiLogin, latestHandler);

async function latestHandler(req, res) {
  try {
    let deviceId = String(req.query.device_id || '').trim();
    if (!deviceId) deviceId = await getDefaultDeviceForUser(req.user);

    if (!deviceId) return res.json({ ok: false, error: 'Chưa có thiết bị' });
    if (!(await userHasDevice(req.user, deviceId))) {
      return res.status(403).json({ ok: false, error: 'Không có quyền xem thiết bị này' });
    }

    const [rows] = await db.query(
      `SELECT * FROM bms_data WHERE device_id = ? ORDER BY id DESC LIMIT 1`,
      [deviceId]
    );

    if (!rows.length) return res.json({ device_id: deviceId, message: 'Chưa có dữ liệu' });

    const row = rows[0];
    if (row.raw_json) {
      try { Object.assign(row, JSON.parse(row.raw_json)); } catch (e) {}
    }

    res.json(row);
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
}

app.get('/api/history', requireApiLogin, async (req, res) => {
  try {
    let deviceId = String(req.query.device_id || '').trim();
    const limit = Math.min(Number(req.query.limit || 100), 500);

    if (!deviceId) deviceId = await getDefaultDeviceForUser(req.user);
    if (!deviceId) return res.json({ ok: true, rows: [] });

    if (!(await userHasDevice(req.user, deviceId))) {
      return res.status(403).json({ ok: false, error: 'Không có quyền xem thiết bị này' });
    }

    const [rows] = await db.query(
      `SELECT id, device_id, pack_v, current_a, soc, temp_c, load_level_w, created_at
       FROM bms_data WHERE device_id = ? ORDER BY id DESC LIMIT ?`,
      [deviceId, limit]
    );

    res.json({ ok: true, rows });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/load-control', requireApiLogin, async (req, res) => {
  try {
    const deviceId = String(req.body.device_id || '').trim();
    const loadW = Number(req.body.load_w);

    if (!deviceId) return res.status(400).json({ ok: false, error: 'Thiếu device_id' });
    if (!isValidLoadW(loadW)) {
      return res.status(400).json({ ok: false, error: 'Mức tải không hợp lệ. Chỉ nhận 0, 250, 500, 750, 1000W' });
    }

    if (!(await userHasDevice(req.user, deviceId))) {
      return res.status(403).json({ ok: false, error: 'Bạn không có quyền điều khiển thiết bị này' });
    }

    if (!mqttClient || !mqttClient.connected) {
      return res.status(500).json({ ok: false, error: 'MQTT chưa kết nối' });
    }

    const topic = `bms/cmd/${deviceId}`;
    const payload = { cmd: 'set_load', device_id: deviceId, load_w: loadW, ts: Date.now() };

    mqttClient.publish(topic, JSON.stringify(payload), { qos: 1, retain: false }, async (err) => {
      if (err) return res.status(500).json({ ok: false, error: err.message });

      await db.query(
        `INSERT INTO load_commands (user_id, username, device_id, load_w, payload)
         VALUES (?, ?, ?, ?, ?)`,
        [req.user.id, req.user.username, deviceId, loadW, JSON.stringify(payload)]
      );

      res.json({ ok: true, message: `Đã gửi lệnh tải ${loadW}W xuống ${deviceId}`, topic, payload });
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/api/settings', requireApiLogin, (req, res) => {
  res.json({ temp_warn: 45, temp_cutoff: 60, cell_ov_mv: 4200, cell_uv_mv: 3000, overcurr_a: 40, auto_chg: 0, auto_dsg: 0 });
});

app.get('/api/settings/set', requireApiLogin, (req, res) => {
  res.json({ ok: true });
});

app.get('/api/alerts/clear', requireApiLogin, (req, res) => {
  res.json({ ok: true });
});

// [FIX] Route /api/cmd bị THIẾU trong bản gốc - đây là lý do các nút CHG ON/OFF,
// DSG ON/OFF, CLEAR ALARM trên trang web (qua domain VPS) không hoạt động: JS
// frontend gọi fetch(API_BASE + '/api/cmd?name=...') nhưng server.js không hề
// định nghĩa route này (chỉ ESP32 có /api/cmd cục bộ, không liên quan tới
// luồng multi-user/multi-device qua VPS). Thêm route này để publish lệnh qua
// MQTT xuống đúng ESP32 tương ứng, giống cách /api/load-control đã làm.
const ALLOWED_SIMPLE_CMDS = ['chg_on', 'chg_off', 'dsg_on', 'dsg_off', 'clear_alarm'];

app.get('/api/cmd', requireApiLogin, async (req, res) => {
  try {
    const name = String(req.query.name || '').trim().toLowerCase();

    if (!ALLOWED_SIMPLE_CMDS.includes(name)) {
      return res.status(400).json({ ok: false, error: 'Lệnh không hợp lệ: ' + name });
    }

    let deviceId = String(req.query.device_id || '').trim();
    if (!deviceId) deviceId = await getDefaultDeviceForUser(req.user);
    if (!deviceId) return res.status(400).json({ ok: false, error: 'Chưa xác định được thiết bị' });

    if (!(await userHasDevice(req.user, deviceId))) {
      return res.status(403).json({ ok: false, error: 'Bạn không có quyền điều khiển thiết bị này' });
    }

    if (!mqttClient || !mqttClient.connected) {
      return res.status(500).json({ ok: false, error: 'MQTT chưa kết nối' });
    }

    const topic = `bms/cmd/${deviceId}`;
    // Gửi dạng JSON {cmd: "..."} để khớp với handleMqttCommand() trên ESP32
    // (đọc doc["cmd"], rồi so khớp chg_on/chg_off/dsg_on/dsg_off/clear_alarm).
    const payload = { cmd: name, device_id: deviceId, ts: Date.now() };

    mqttClient.publish(topic, JSON.stringify(payload), { qos: 1, retain: false }, (err) => {
      if (err) return res.status(500).json({ ok: false, error: err.message });
      res.json({ ok: true, message: `Đã gửi lệnh ${name} xuống ${deviceId}`, topic, payload });
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

async function start() {
  db = await mysql.createPool(DB_CONFIG);

  mqttClient = mqtt.connect({
    host: MQTT_CONFIG.host,
    port: MQTT_CONFIG.port,
    username: MQTT_CONFIG.username,
    password: MQTT_CONFIG.password
  });

  mqttClient.on('connect', () => {
    console.log('MQTT connected');
    mqttClient.subscribe(MQTT_TOPIC_DATA, (err) => {
      if (err) console.error('MQTT subscribe error:', err.message);
      else console.log('Subscribed:', MQTT_TOPIC_DATA);
    });
  });

  mqttClient.on('message', async (topic, message) => {
    try {
      const raw = JSON.parse(message.toString());
      const data = await saveBmsData(raw);
      io.emit('bms_data', data);
    } catch (err) {
      console.error('MQTT message error:', err.message);
    }
  });

  mqttClient.on('error', err => console.error('MQTT error:', err.message));

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`BMS server running on port ${PORT}`);
  });
}

start().catch(err => {
  console.error(err);
  process.exit(1);
});
