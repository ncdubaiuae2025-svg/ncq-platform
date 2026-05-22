const express = require('express');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json());

const DATABASE_URL = process.env.DATABASE_URL;
const JWT_SECRET = process.env.JWT_SECRET || 'fallback_secret';
const PORT = process.env.PORT || 3000;

const pool = new Pool({ connectionString: DATABASE_URL, ssl: { rejectUnauthorized: false } });

// ==================== دالة تهيئة قاعدة البيانات الكاملة ====================
async function initializeDatabase() {
    try {
        // التحقق من وجود جدول persons (كجدول أساسي)
        const res = await pool.query(`
            SELECT EXISTS (
                SELECT FROM information_schema.tables 
                WHERE table_schema = 'public' AND table_name = 'persons'
            );
        `);
        if (res.rows[0].exists) {
            console.log('✅ Database schema already exists. Skipping initialization.');
            return;
        }

        console.log('🔄 Database schema not found. Creating all tables from schema.sql...');

        // قراءة ملف schema.sql (السكريبت الطويل v8.0)
        const schemaPath = path.join(__dirname, 'schema.sql');
        if (!fs.existsSync(schemaPath)) {
            throw new Error(`schema.sql not found at ${schemaPath}`);
        }
        const schemaSQL = fs.readFileSync(schemaPath, 'utf8');

        // تنفيذ السكريبت (إنشاء جميع الجداول)
        await pool.query(schemaSQL);
        console.log('✅ All database tables created successfully.');
    } catch (err) {
        console.error('❌ Error initializing database:', err.message);
        // لا نوقف الخادم، لكن نلقي الخطأ لظهوره في logs
    }
}

// ==================== API التسجيل وتسجيل الدخول (نفس الكود المبسط الذي يعمل) ====================
app.post('/api/auth/register', async (req, res) => {
    const { first_name, last_name, email, password, gender } = req.body;
    if (!first_name || !last_name || !email || !password) {
        return res.status(400).json({ error: 'Missing fields' });
    }
    try {
        const hashed = await bcrypt.hash(password, 10);
        const person = await pool.query(
            `INSERT INTO persons (first_name, last_name, email, gender) VALUES ($1,$2,$3,$4) RETURNING person_id`,
            [first_name, last_name, email, gender || 'M']
        );
        const personId = person.rows[0].person_id;
        const role = (await pool.query(`SELECT COUNT(*) FROM users`)).rows[0].count === 0 ? 'admin' : 'member';
        await pool.query(
            `INSERT INTO users (person_id, email, password_hash, role) VALUES ($1,$2,$3,$4)`,
            [personId, email, hashed, role]
        );
        await pool.query(
            `INSERT INTO wallet_assets (person_id, asset_code, balance) VALUES ($1, 'NCQ', 0)`,
            [personId]
        );
        res.json({ message: 'Registration successful', role });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body;
    try {
        const user = await pool.query(
            `SELECT u.user_id, u.password_hash, u.role, p.person_id, p.first_name, p.last_name 
             FROM users u JOIN persons p ON u.person_id = p.person_id WHERE u.email = $1`,
            [email]
        );
        if (user.rows.length === 0) return res.status(401).json({ error: 'Invalid credentials' });
        const valid = await bcrypt.compare(password, user.rows[0].password_hash);
        if (!valid) return res.status(401).json({ error: 'Invalid credentials' });
        const token = jwt.sign(
            { user_id: user.rows[0].user_id, person_id: user.rows[0].person_id, role: user.rows[0].role },
            JWT_SECRET,
            { expiresIn: '7d' }
        );
        res.json({ token, person: { full_name: `${user.rows[0].first_name} ${user.rows[0].last_name}` } });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// ==================== واجهة أمامية بسيطة (تعمل 100%) ====================
app.get('/', (req, res) => {
    res.send(`
        <!DOCTYPE html>
        <html>
        <head><title>NCQ - تسجيل الدخول</title><meta charset="UTF-8"></head>
        <body style="font-family:Arial; text-align:center; margin-top:50px;">
            <h1>منصة NCQ</h1>
            <div id="register">
                <h3>تسجيل جديد</h3>
                <input type="text" id="regFirstName" placeholder="الاسم الأول"><br>
                <input type="text" id="regLastName" placeholder="اسم العائلة"><br>
                <input type="email" id="regEmail" placeholder="البريد الإلكتروني"><br>
                <input type="password" id="regPassword" placeholder="كلمة المرور"><br>
                <button onclick="register()">تسجيل</button>
            </div>
            <hr>
            <div id="login">
                <h3>تسجيل الدخول</h3>
                <input type="email" id="loginEmail" placeholder="البريد الإلكتروني"><br>
                <input type="password" id="loginPassword" placeholder="كلمة المرور"><br>
                <button onclick="login()">دخول</button>
            </div>
            <pre id="result" style="background:#eee; padding:10px; margin-top:20px;"></pre>
            <script>
                const API = '/api';
                async function register() {
                    const first_name = document.getElementById('regFirstName').value;
                    const last_name = document.getElementById('regLastName').value;
                    const email = document.getElementById('regEmail').value;
                    const password = document.getElementById('regPassword').value;
                    if (!first_name || !last_name || !email || !password) {
                        alert('جميع الحقول مطلوبة');
                        return;
                    }
                    try {
                        const res = await fetch(API+'/auth/register', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ first_name, last_name, email, password, gender: 'M' })
                        });
                        const data = await res.json();
                        if (!res.ok) throw new Error(data.error);
                        document.getElementById('result').innerText = '✅ تم التسجيل بنجاح! يمكنك تسجيل الدخول الآن.';
                    } catch(err) {
                        document.getElementById('result').innerText = '❌ ' + err.message;
                    }
                }
                async function login() {
                    const email = document.getElementById('loginEmail').value;
                    const password = document.getElementById('loginPassword').value;
                    if (!email || !password) {
                        alert('أدخل البريد وكلمة المرور');
                        return;
                    }
                    try {
                        const res = await fetch(API+'/auth/login', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ email, password })
                        });
                        const data = await res.json();
                        if (!res.ok) throw new Error(data.error);
                        localStorage.setItem('token', data.token);
                        document.getElementById('result').innerHTML = '✅ مرحباً ' + data.person.full_name + '<br>تم حفظ التوكن. يمكنك الآن استخدام التطبيق.';
                    } catch(err) {
                        document.getElementById('result').innerText = '❌ ' + err.message;
                    }
                }
            </script>
        </body>
        </html>
    `);
});

// ==================== تشغيل الخادم ====================
initializeDatabase().then(() => {
    app.listen(PORT, () => console.log(`✅ NCQ Complete Server running on port ${PORT}`));
});
