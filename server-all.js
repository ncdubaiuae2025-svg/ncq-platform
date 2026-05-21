const express = require('express');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');

const app = express();
app.use(express.json());

// ==================== اتصال قاعدة البيانات ====================
const pool = new Pool({
    host: '127.0.0.1',
    port: 5432,
    database: 'clan_platform_final',
    user: 'postgres',
    password: 'clan12',
});

// ==================== دوال مساعدة ====================
const JWT_SECRET = 'ncq_secret_key_2025';
function generateToken(userId, personId, tribalCode, role) {
    return jwt.sign({ user_id: userId, person_id: personId, tribal_code: tribalCode, role }, JWT_SECRET, { expiresIn: '7d' });
}

// ==================== مسارات API ====================
app.post('/api/auth/register', async (req, res) => {
    const { first_name, last_name, email, password, gender } = req.body;
    if (!first_name || !last_name || !email || !password) {
        return res.status(400).json({ error: 'الاسم الأول، اسم العائلة، البريد وكلمة المرور مطلوبة' });
    }
    try {
        const hashed = await bcrypt.hash(password, 10);
        const personRes = await pool.query(
            `INSERT INTO persons (first_name, last_name, email, gender) VALUES ($1, $2, $3, $4) RETURNING person_id`,
            [first_name, last_name, email, gender || 'M']
        );
        const personId = personRes.rows[0].person_id;
        await pool.query(`INSERT INTO users (person_id, email, password_hash, role) VALUES ($1, $2, $3, 'member')`, [personId, email, hashed]);
        await pool.query(`INSERT INTO wallet_assets (person_id, asset_code, balance) VALUES ($1, 'NCQ', 0)`, [personId]);
        res.status(201).json({ message: 'تم التسجيل بنجاح' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body;
    try {
        const userRes = await pool.query(
            `SELECT u.user_id, u.password_hash, u.role, p.person_id, p.first_name, p.last_name 
             FROM users u JOIN persons p ON u.person_id = p.person_id WHERE u.email = $1`,
            [email]
        );
        if (userRes.rows.length === 0) return res.status(401).json({ error: 'بريد أو كلمة مرور غير صحيحة' });
        const user = userRes.rows[0];
        const valid = await bcrypt.compare(password, user.password_hash);
        if (!valid) return res.status(401).json({ error: 'بريد أو كلمة مرور غير صحيحة' });
        const tribalCode = `NCQ.I.${user.person_id}`;
        const token = generateToken(user.user_id, user.person_id, tribalCode, user.role);
        res.json({ token, person: { tribal_code: tribalCode, full_name: `${user.first_name} ${user.last_name}` } });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/profile', async (req, res) => {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'غير مصرح' });
    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        const personRes = await pool.query(`SELECT first_name, last_name, email FROM persons WHERE person_id = $1`, [decoded.person_id]);
        if (personRes.rows.length === 0) return res.status(404).json({ error: 'مستخدم غير موجود' });
        res.json({ ...personRes.rows[0], tribal_code: decoded.tribal_code });
    } catch (err) {
        res.status(401).json({ error: 'توكن غير صالح' });
    }
});

app.get('/api/wallet/assets', async (req, res) => {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'غير مصرح' });
    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        const assets = await pool.query(`SELECT asset_code, balance FROM wallet_assets WHERE person_id = $1`, [decoded.person_id]);
        res.json(assets.rows);
    } catch (err) {
        res.status(401).json({ error: 'توكن غير صالح' });
    }
});

// ==================== الواجهة الأمامية (مدمجة) ====================
app.get('/', (req, res) => {
    res.send(`
<!DOCTYPE html>
<html dir="rtl">
<head>
    <meta charset="UTF-8">
    <title>منصة NCQ - النظام المتكامل</title>
    <style>
        body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background: #f0f2f5; margin: 0; padding: 20px; }
        .container { max-width: 600px; margin: auto; background: white; border-radius: 12px; box-shadow: 0 2px 10px rgba(0,0,0,0.1); padding: 20px; }
        h1 { color: #1e3a8a; text-align: center; }
        input, button { width: 100%; padding: 10px; margin: 8px 0; border-radius: 8px; border: 1px solid #ccc; }
        button { background: #2563eb; color: white; cursor: pointer; border: none; font-weight: bold; }
        button:hover { background: #1d4ed8; }
        .error { color: red; }
        .success { color: green; }
        pre { background: #f1f5f9; padding: 10px; border-radius: 8px; overflow-x: auto; }
    </style>
</head>
<body>
<div class="container">
    <h1>🏦 منصة NCQ</h1>
    <div id="loginView">
        <input type="email" id="email" placeholder="البريد الإلكتروني" value="test@example.com">
        <input type="password" id="password" placeholder="كلمة المرور" value="123456">
        <button onclick="register()">📝 تسجيل جديد</button>
        <button onclick="login()">🔐 تسجيل دخول</button>
        <div id="msg" class="error"></div>
    </div>
    <div id="profileView" style="display:none;">
        <h2>مرحباً، <span id="userName"></span></h2>
        <p><strong>الرمز القبلي:</strong> <span id="tribalCode"></span></p>
        <button onclick="showWallet()">💰 عرض محفظتي</button>
        <pre id="walletData"></pre>
        <button onclick="logout()" style="background:#dc2626;">🚪 تسجيل خروج</button>
    </div>
</div>

<script>
    let token = localStorage.getItem('token');
    const API = '/api';

    async function call(endpoint, method, body) {
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers['Authorization'] = 'Bearer ' + token;
        const res = await fetch(API + endpoint, { method, headers, body: body ? JSON.stringify(body) : null });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'حدث خطأ');
        return data;
    }

    async function register() {
        const email = document.getElementById('email').value;
        const password = document.getElementById('password').value;
        if (!email || !password) { alert('أدخل البريد وكلمة المرور'); return; }
        try {
            await call('/auth/register', 'POST', {
                first_name: 'مستخدم',
                last_name: 'جديد',
                email,
                password,
                gender: 'M'
            });
            document.getElementById('msg').innerHTML = '<span class="success">✅ تم التسجيل، يمكنك تسجيل الدخول الآن</span>';
        } catch (err) {
            document.getElementById('msg').innerHTML = '<span class="error">❌ ' + err.message + '</span>';
        }
    }

    async function login() {
        const email = document.getElementById('email').value;
        const password = document.getElementById('password').value;
        try {
            const data = await call('/auth/login', 'POST', { email, password });
            token = data.token;
            localStorage.setItem('token', token);
            const profile = await call('/profile', 'GET');
            document.getElementById('loginView').style.display = 'none';
            document.getElementById('profileView').style.display = 'block';
            document.getElementById('userName').innerText = profile.full_name;
            document.getElementById('tribalCode').innerText = profile.tribal_code;
        } catch (err) {
            document.getElementById('msg').innerHTML = '<span class="error">❌ ' + err.message + '</span>';
        }
    }

    async function showWallet() {
        try {
            const assets = await call('/wallet/assets', 'GET');
            document.getElementById('walletData').innerText = JSON.stringify(assets, null, 2);
        } catch (err) {
            alert(err.message);
        }
    }

    function logout() {
        localStorage.removeItem('token');
        token = null;
        document.getElementById('loginView').style.display = 'block';
        document.getElementById('profileView').style.display = 'none';
        document.getElementById('msg').innerHTML = '';
    }

    window.onload = () => {
        if (localStorage.getItem('token')) {
            login();
        }
    };
</script>
</body>
</html>
    `);
});

// ==================== تشغيل الخادم ====================
const PORT = 3000;
app.listen(PORT, () => {
    console.log(`✅ NCQ API + UI running on http://127.0.0.1:${PORT}`);
});