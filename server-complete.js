// ======================================================
// server-complete.js - NCQ Platform (Final)
// شامل: API, Admin Panel, User Panel, Auto DB Initialization
// ======================================================

const express = require('express');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json());

// ==================== قراءة متغيرات البيئة ====================
const DATABASE_URL = process.env.DATABASE_URL;
const JWT_SECRET = process.env.JWT_SECRET || 'fallback_secret_change_me';
const PORT = process.env.PORT || 3000;

if (!DATABASE_URL) {
    console.error('❌ DATABASE_URL environment variable is not set.');
    process.exit(1);
}

// ==================== اتصال قاعدة البيانات ====================
const pool = new Pool({
    connectionString: DATABASE_URL,
    ssl: { rejectUnauthorized: false } // ضروري لـ Render
});

// ==================== دالة تهيئة قاعدة البيانات (إنشاء الجداول تلقائياً) ====================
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

        console.log('🔄 Database schema not found. Creating tables from schema.sql...');

        // قراءة ملف schema.sql من نفس المجلد
        const schemaPath = path.join(__dirname, 'schema.sql');
        if (!fs.existsSync(schemaPath)) {
            throw new Error(`schema.sql not found at ${schemaPath}`);
        }
        const schemaSQL = fs.readFileSync(schemaPath, 'utf8');

        // تنفيذ السكريبت (إنشاء الجداول)
        await pool.query(schemaSQL);
        console.log('✅ Database tables created successfully.');
    } catch (err) {
        console.error('❌ Error initializing database:', err.message);
        // لا نوقف الخادم، لكن نلقي الخطأ لظهوره في logs
    }
}

// ==================== دوال مساعدة ====================
function generateToken(userId, personId, tribalCode, role) {
    return jwt.sign({ user_id: userId, person_id: personId, tribal_code: tribalCode, role }, JWT_SECRET, { expiresIn: '7d' });
}

const verifyToken = async (req, res, next) => {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'Unauthorized' });
    try {
        req.user = jwt.verify(token, JWT_SECRET);
        next();
    } catch { res.status(401).json({ error: 'Invalid token' }); }
};

const verifyAdmin = async (req, res, next) => {
    await verifyToken(req, res, () => {
        if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin only' });
        next();
    });
};

// ==================== مسارات المصادقة (عامة) ====================
app.post('/api/auth/register', async (req, res) => {
    const { first_name, last_name, email, password, gender } = req.body;
    if (!first_name || !last_name || !email || !password) {
        return res.status(400).json({ error: 'Missing required fields' });
    }
    try {
        const hashed = await bcrypt.hash(password, 10);
        const personRes = await pool.query(
            `INSERT INTO persons (first_name, last_name, email, gender) VALUES ($1,$2,$3,$4) RETURNING person_id`,
            [first_name, last_name, email, gender || 'M']
        );
        const personId = personRes.rows[0].person_id;
        // أول مستخدم يصبح admin (اختياري، يمكن تعديله)
        const role = (await pool.query(`SELECT COUNT(*) FROM users`)).rows[0].count === 0 ? 'admin' : 'member';
        await pool.query(
            `INSERT INTO users (person_id, email, password_hash, role) VALUES ($1,$2,$3,$4)`,
            [personId, email, hashed, role]
        );
        await pool.query(
            `INSERT INTO wallet_assets (person_id, asset_code, balance) VALUES ($1, 'NCQ', 0)`,
            [personId]
        );
        res.status(201).json({ message: 'Registered successfully', role });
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
        if (userRes.rows.length === 0) return res.status(401).json({ error: 'Invalid credentials' });
        const user = userRes.rows[0];
        const valid = await bcrypt.compare(password, user.password_hash);
        if (!valid) return res.status(401).json({ error: 'Invalid credentials' });
        const tribalCode = `NCQ.I.${user.person_id}`;
        const token = generateToken(user.user_id, user.person_id, tribalCode, user.role);
        res.json({ token, person: { tribal_code: tribalCode, full_name: `${user.first_name} ${user.last_name}`, role: user.role } });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// ==================== مسارات المستخدم العادي ====================
app.get('/api/profile', verifyToken, async (req, res) => {
    const result = await pool.query(`SELECT first_name, last_name, email FROM persons WHERE person_id = $1`, [req.user.person_id]);
    if (!result.rows.length) return res.status(404).json({ error: 'Not found' });
    res.json({ ...result.rows[0], tribal_code: req.user.tribal_code });
});

app.get('/api/wallet/assets', verifyToken, async (req, res) => {
    const { displayed_only = 'false' } = req.query;
    let query = `SELECT wa.asset_code, ab.asset_name, wa.balance FROM wallet_assets wa JOIN assets_base ab ON wa.asset_code = ab.asset_code WHERE wa.person_id = $1`;
    const params = [req.user.person_id];
    if (displayed_only === 'true') {
        query += ` AND wa.asset_code IN (SELECT asset_code FROM user_displayed_assets WHERE user_id = $2)`;
        params.push(req.user.user_id);
    }
    const assets = await pool.query(query, params);
    res.json(assets.rows);
});

app.post('/api/transfer', verifyToken, async (req, res) => {
    const { to_tribal_code, asset_code, amount } = req.body;
    if (!to_tribal_code || !asset_code || amount <= 0) return res.status(400).json({ error: 'Invalid data' });
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const recipient = await client.query(
            `SELECT person_id FROM persons WHERE person_id = (SELECT person_id FROM tribal_timeline WHERE tribal_code = $1 AND valid_until IS NULL)`,
            [to_tribal_code]
        );
        if (!recipient.rows.length) return res.status(404).json({ error: 'Recipient not found' });
        const fromId = req.user.person_id, toId = recipient.rows[0].person_id;
        const senderBalance = await client.query(`SELECT balance FROM wallet_assets WHERE person_id = $1 AND asset_code = $2 FOR UPDATE`, [fromId, asset_code]);
        if (!senderBalance.rows.length || senderBalance.rows[0].balance < amount) return res.status(400).json({ error: 'Insufficient balance' });
        await client.query(`UPDATE wallet_assets SET balance = balance - $1 WHERE person_id = $2 AND asset_code = $3`, [amount, fromId, asset_code]);
        await client.query(`INSERT INTO wallet_assets (person_id, asset_code, balance) VALUES ($1, $2, $3) ON CONFLICT (person_id, asset_code) DO UPDATE SET balance = wallet_assets.balance + EXCLUDED.balance`, [toId, asset_code, amount]);
        await client.query('COMMIT');
        res.json({ message: 'Transfer successful' });
    } catch (err) { await client.query('ROLLBACK'); res.status(500).json({ error: err.message }); }
    finally { client.release(); }
});

// إدارة الأصول المعروضة
app.get('/api/user/displayed-assets', verifyToken, async (req, res) => {
    const assets = await pool.query(`SELECT asset_code, display_order FROM user_displayed_assets WHERE user_id = $1 ORDER BY display_order`, [req.user.user_id]);
    res.json(assets.rows);
});

app.post('/api/user/displayed-assets', verifyToken, async (req, res) => {
    const { asset_code } = req.body;
    await pool.query(
        `INSERT INTO user_displayed_assets (user_id, asset_code, display_order) VALUES ($1, $2, (SELECT COALESCE(MAX(display_order),0)+1 FROM user_displayed_assets WHERE user_id=$1)) ON CONFLICT DO NOTHING`,
        [req.user.user_id, asset_code]
    );
    res.json({ message: 'Added' });
});

app.delete('/api/user/displayed-assets/:asset_code', verifyToken, async (req, res) => {
    await pool.query(`DELETE FROM user_displayed_assets WHERE user_id = $1 AND asset_code = $2`, [req.user.user_id, req.params.asset_code]);
    res.json({ message: 'Removed' });
});

// ==================== شراء وبيع الذهب والفضة ====================
app.post('/api/trade/metal', verifyToken, async (req, res) => {
    const { metal_code, currency_code, operation, quantity } = req.body;
    if (!['XAU','XAG'].includes(metal_code)) return res.status(400).json({ error: 'Invalid metal' });
    if (!['buy','sell'].includes(operation)) return res.status(400).json({ error: 'Invalid operation' });
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const priceRow = await client.query(`SELECT price FROM asset_prices WHERE asset_code = $1 AND currency = $2 AND effective_date = CURRENT_DATE`, [metal_code, currency_code]);
        if (!priceRow.rows.length) return res.status(400).json({ error: 'Price not available' });
        const price = priceRow.rows[0].price;
        const total = quantity * price;
        const personId = req.user.person_id;
        if (operation === 'buy') {
            const balance = await client.query(`SELECT balance FROM wallet_assets WHERE person_id = $1 AND asset_code = $2 FOR UPDATE`, [personId, currency_code]);
            if (!balance.rows.length || balance.rows[0].balance < total) return res.status(400).json({ error: 'Insufficient balance' });
            await client.query(`UPDATE wallet_assets SET balance = balance - $1 WHERE person_id = $2 AND asset_code = $3`, [total, personId, currency_code]);
            await client.query(`INSERT INTO wallet_assets (person_id, asset_code, balance) VALUES ($1, $2, $3) ON CONFLICT (person_id, asset_code) DO UPDATE SET balance = wallet_assets.balance + EXCLUDED.balance`, [personId, metal_code, quantity]);
        } else {
            const metalBalance = await client.query(`SELECT balance FROM wallet_assets WHERE person_id = $1 AND asset_code = $2 FOR UPDATE`, [personId, metal_code]);
            if (!metalBalance.rows.length || metalBalance.rows[0].balance < quantity) return res.status(400).json({ error: 'Insufficient metal' });
            await client.query(`UPDATE wallet_assets SET balance = balance - $1 WHERE person_id = $2 AND asset_code = $3`, [quantity, personId, metal_code]);
            await client.query(`INSERT INTO wallet_assets (person_id, asset_code, balance) VALUES ($1, $2, $3) ON CONFLICT (person_id, asset_code) DO UPDATE SET balance = wallet_assets.balance + EXCLUDED.balance`, [personId, currency_code, total]);
        }
        await client.query('COMMIT');
        res.json({ message: `${operation} ${quantity} ${metal_code} done`, total });
    } catch (err) { await client.query('ROLLBACK'); res.status(500).json({ error: err.message }); }
    finally { client.release(); }
});

// ==================== الأسهم ====================
app.get('/api/stock/available', async (req, res) => {
    const stocks = await pool.query(`
        SELECT s.asset_code, a.asset_name, s.company_entity_id, e.name AS company_name, s.available_shares, s.price_per_share, s.currency
        FROM stock_issuance s
        JOIN assets_base a ON s.asset_code = a.asset_code
        JOIN entities e ON s.company_entity_id = e.entity_id
        WHERE s.status = 'active' AND s.available_shares > 0
    `);
    res.json(stocks.rows);
});

app.post('/api/stock/issuance', verifyToken, async (req, res) => {
    const { company_entity_id, asset_code, total_shares, price_per_share, currency } = req.body;
    const ownerCheck = await pool.query(`SELECT person_id FROM entities WHERE entity_id = $1`, [company_entity_id]);
    if (ownerCheck.rows[0]?.person_id !== req.user.person_id && req.user.role !== 'admin')
        return res.status(403).json({ error: 'Not authorized' });
    await pool.query(
        `INSERT INTO assets_base (asset_code, asset_name, category_id, issuer_entity_id, is_tradable, is_basic_share) 
         VALUES ($1, $2, (SELECT category_id FROM asset_categories WHERE category_name='stock'), $3, true, true) ON CONFLICT DO NOTHING`,
        [asset_code, `Shares of ${company_entity_id}`, company_entity_id]
    );
    await pool.query(
        `INSERT INTO stock_issuance (company_entity_id, asset_code, total_shares, available_shares, price_per_share, currency, status) 
         VALUES ($1,$2,$3,$3,$4,$5,'active') ON CONFLICT (asset_code) DO UPDATE SET total_shares = EXCLUDED.total_shares, available_shares = EXCLUDED.available_shares`,
        [company_entity_id, asset_code, total_shares, price_per_share, currency]
    );
    res.json({ message: 'Issuance created' });
});

app.post('/api/stock/buy', verifyToken, async (req, res) => {
    const { asset_code, quantity } = req.body;
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const issuance = await client.query(`SELECT * FROM stock_issuance WHERE asset_code = $1 AND status = 'active' AND available_shares >= $2 FOR UPDATE`, [asset_code, quantity]);
        if (!issuance.rows.length) return res.status(400).json({ error: 'Not enough shares' });
        const { price_per_share, currency } = issuance.rows[0];
        const total = quantity * price_per_share;
        const buyerId = req.user.person_id;
        const balance = await client.query(`SELECT balance FROM wallet_assets WHERE person_id = $1 AND asset_code = $2 FOR UPDATE`, [buyerId, currency]);
        if (!balance.rows.length || balance.rows[0].balance < total) return res.status(400).json({ error: 'Insufficient balance' });
        await client.query(`UPDATE wallet_assets SET balance = balance - $1 WHERE person_id = $2 AND asset_code = $3`, [total, buyerId, currency]);
        await client.query(`INSERT INTO wallet_assets (person_id, asset_code, balance) VALUES ($1, $2, $3) ON CONFLICT (person_id, asset_code) DO UPDATE SET balance = wallet_assets.balance + EXCLUDED.balance`, [buyerId, asset_code, quantity]);
        await client.query(`UPDATE stock_issuance SET available_shares = available_shares - $1 WHERE asset_code = $2`, [quantity, asset_code]);
        await client.query('COMMIT');
        res.json({ message: `Bought ${quantity} shares`, total });
    } catch (err) { await client.query('ROLLBACK'); res.status(500).json({ error: err.message }); }
    finally { client.release(); }
});

// ==================== إدارة الكيانات (الشركات والفروع) ====================
app.post('/api/entities', verifyToken, async (req, res) => {
    const { entity_type_code, sector_code, name, legal_name, tax_number, registration_number, parent_entity_id } = req.body;
    try {
        const typeRes = await pool.query(`SELECT entity_type_id FROM entity_types WHERE type_code = $1`, [entity_type_code]);
        if (!typeRes.rows.length) return res.status(400).json({ error: 'Invalid entity type' });
        const entity_type_id = typeRes.rows[0].entity_type_id;
        let sector_id = null;
        if (sector_code) {
            const sectorRes = await pool.query(`SELECT sector_id FROM entity_sectors WHERE sector_code = $1`, [sector_code]);
            if (sectorRes.rows.length) sector_id = sectorRes.rows[0].sector_id;
        }
        // توليد entity_code مبسط
        const codeRes = await pool.query(
            `SELECT 'NCQ.' || UPPER($1) || '.' || LPAD(COALESCE(MAX(CAST(split_part(entity_code, '.', 3) AS INTEGER)), 0)::TEXT, 5, '0') AS code FROM entities WHERE entity_code LIKE 'NCQ.' || UPPER($1) || '.%'`,
            [entity_type_code]
        );
        const entity_code = codeRes.rows[0].code;
        const result = await pool.query(
            `INSERT INTO entities (entity_type_id, sector_id, person_id, parent_entity_id, name, legal_name, tax_number, registration_number, entity_code, is_active)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true) RETURNING entity_id, entity_code`,
            [entity_type_id, sector_id, req.user.person_id, parent_entity_id, name, legal_name, tax_number, registration_number, entity_code]
        );
        res.status(201).json({ entity: { id: result.rows[0].entity_id, code: result.rows[0].entity_code } });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// ==================== المنتجات والدفعات والبيع ====================
app.post('/api/products', verifyToken, async (req, res) => {
    const { name, gtin, unit, default_price, manufacturer_entity_id } = req.body;
    try {
        const skuRes = await pool.query(
            `SELECT 'NCQ.' || COALESCE((SELECT manufacturer_code FROM entities WHERE entity_id=$1), 'UNKNOWN') || '.' || LPAD(COALESCE(MAX(CAST(split_part(sku, '.', 3) AS INTEGER)), 0)::TEXT, 5, '0') AS sku FROM inventory_items WHERE sku LIKE 'NCQ.' || (SELECT manufacturer_code FROM entities WHERE entity_id=$1) || '.%'`,
            [manufacturer_entity_id]
        );
        const sku = skuRes.rows[0].sku;
        const result = await pool.query(
            `INSERT INTO inventory_items (sku, name, gtin, unit, default_price, manufacturer_entity_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING item_id, sku`,
            [sku, name, gtin, unit, default_price, manufacturer_entity_id]
        );
        res.status(201).json(result.rows[0]);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/batches', verifyToken, async (req, res) => {
    const { item_id, manufacturer_entity_id, producing_branch_id, batch_number, production_date, expiry_date, quantity_produced, unit } = req.body;
    try {
        const itemRes = await pool.query(`SELECT sku FROM inventory_items WHERE item_id = $1`, [item_id]);
        const itemSku = itemRes.rows[0].sku;
        const branchRes = await pool.query(`SELECT COALESCE(manufacturer_code, 'BR'||entity_id) AS code FROM entities WHERE entity_id = $1`, [producing_branch_id]);
        const branchCode = branchRes.rows[0].code;
        const dateStr = production_date.replace(/-/g, '');
        const internalCode = `${itemSku}.${branchCode}.${dateStr}.001`;
        await pool.query(
            `INSERT INTO batches (item_id, manufacturer_entity_id, producing_branch_id, batch_number, internal_batch_code, production_date, expiry_date, quantity_produced, unit) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [item_id, manufacturer_entity_id, producing_branch_id, batch_number, internalCode, production_date, expiry_date, quantity_produced, unit]
        );
        await pool.query(
            `INSERT INTO inventory_balances (item_id, entity_id, quantity) VALUES ($1, $2, $3) ON CONFLICT (item_id, entity_id, location_id) DO UPDATE SET quantity = inventory_balances.quantity + EXCLUDED.quantity`,
            [item_id, producing_branch_id, quantity_produced]
        );
        res.json({ message: 'Batch added' });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/sell', verifyToken, async (req, res) => {
    const { from_entity_id, to_entity_id, items, transaction_date } = req.body;
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        let total = 0;
        for (const it of items) total += it.quantity * it.unit_price;
        const transRes = await client.query(
            `INSERT INTO transactions (transaction_type, from_entity_id, to_entity_id, transaction_date, total_amount, currency, status) VALUES ('sale', $1, $2, $3, $4, 'USD', 'posted') RETURNING transaction_id`,
            [from_entity_id, to_entity_id, transaction_date, total]
        );
        const transaction_id = transRes.rows[0].transaction_id;
        for (const it of items) {
            await client.query(
                `INSERT INTO transaction_lines (transaction_id, item_id, batch_id, quantity, unit_price) VALUES ($1,$2,$3,$4,$5)`,
                [transaction_id, it.item_id, it.batch_id, it.quantity, it.unit_price]
            );
            await client.query(
                `UPDATE inventory_balances SET quantity = quantity - $1 WHERE item_id = $2 AND entity_id = $3`,
                [it.quantity, it.item_id, from_entity_id]
            );
        }
        await client.query('COMMIT');
        res.json({ message: 'Sale completed', total });
    } catch (err) { await client.query('ROLLBACK'); res.status(500).json({ error: err.message }); }
    finally { client.release(); }
});

// ==================== مسارات الإدارة (لمجلس الأمناء) ====================
app.get('/api/admin/users', verifyAdmin, async (req, res) => {
    const users = await pool.query(`
        SELECT u.user_id, u.email, u.role, u.is_active, p.first_name, p.last_name,
               (SELECT tribal_code FROM tribal_timeline WHERE person_id = p.person_id AND valid_until IS NULL) AS tribal_code
        FROM users u JOIN persons p ON u.person_id = p.person_id
    `);
    res.json(users.rows);
});

app.patch('/api/admin/users/:userId/role', verifyAdmin, async (req, res) => {
    const { role } = req.body;
    if (!['member','admin'].includes(role)) return res.status(400).json({ error: 'Invalid role' });
    await pool.query(`UPDATE users SET role = $1 WHERE user_id = $2`, [role, req.params.userId]);
    res.json({ message: 'Role updated' });
});

app.patch('/api/admin/users/:userId/toggle', verifyAdmin, async (req, res) => {
    const user = await pool.query(`SELECT is_active FROM users WHERE user_id = $1`, [req.params.userId]);
    if (!user.rows.length) return res.status(404).json({ error: 'User not found' });
    await pool.query(`UPDATE users SET is_active = $1 WHERE user_id = $2`, [!user.rows[0].is_active, req.params.userId]);
    res.json({ message: 'Toggled' });
});

app.get('/api/admin/currencies', verifyAdmin, async (req, res) => {
    const currencies = await pool.query(`SELECT * FROM currencies ORDER BY currency_code`);
    res.json(currencies.rows);
});

app.post('/api/admin/currencies', verifyAdmin, async (req, res) => {
    const { currency_code, currency_name, symbol, decimal_places, source_type, api_url } = req.body;
    if (!currency_code || !currency_name || !source_type) return res.status(400).json({ error: 'Missing fields' });
    await pool.query(
        `INSERT INTO currencies (currency_code, currency_name, symbol, decimal_places, source_type, api_url, is_active) VALUES ($1,$2,$3,$4,$5,$6,true)`,
        [currency_code, currency_name, symbol, decimal_places, source_type, api_url]
    );
    res.status(201).json({ message: 'Currency added' });
});

app.post('/api/admin/exchange-rate/manual', verifyAdmin, async (req, res) => {
    const { from_currency, to_currency, rate } = req.body;
    await pool.query(
        `INSERT INTO exchange_rates (from_currency, to_currency, rate, effective_date, source) VALUES ($1,$2,$3,CURRENT_DATE,'manual') ON CONFLICT (from_currency, to_currency, effective_date) DO UPDATE SET rate = EXCLUDED.rate`,
        [from_currency, to_currency, rate]
    );
    res.json({ message: 'Rate updated' });
});

app.get('/api/admin/stats', verifyAdmin, async (req, res) => {
    const usersCount = await pool.query(`SELECT COUNT(*) FROM users`);
    const totalNCQ = await pool.query(`SELECT SUM(balance) FROM wallet_assets WHERE asset_code='NCQ'`);
    res.json({ users: parseInt(usersCount.rows[0].count), totalNCQ: parseFloat(totalNCQ.rows[0].sum || 0) });
});

// ==================== واجهة أمامية مدمجة ====================
app.get('/', (req, res) => {
    res.send(`
<!DOCTYPE html>
<html dir="rtl">
<head><meta charset="UTF-8"><title>NCQ - منصة القبيلة</title><style>
body{font-family:Arial;background:#f0f2f5;margin:0;padding:20px;}
.container{max-width:1200px;margin:auto;background:white;border-radius:12px;padding:20px;}
.nav{display:flex;gap:10px;background:#1e293b;padding:10px;border-radius:8px;margin-bottom:20px;}
.nav button{background:#475569;color:white;border:none;padding:8px 16px;border-radius:6px;cursor:pointer;}
.nav button.active{background:#2563eb;}
.card{border:1px solid #ddd;border-radius:12px;padding:15px;margin-bottom:20px;}
input,select,button{width:100%;padding:8px;margin:5px 0;border-radius:6px;border:1px solid #ccc;}
button{background:#2563eb;color:white;cursor:pointer;}
.error{color:red;} .success{color:green;}
</style></head>
<body><div class="container"><h1>🏦 منصة NCQ</h1>
<div id="loginView">
    <input type="email" id="email" placeholder="البريد الإلكتروني" value="admin@ncq.com">
    <input type="password" id="password" placeholder="كلمة المرور" value="123456">
    <div><button onclick="register()">تسجيل جديد</button> <button onclick="login()">تسجيل دخول</button></div>
    <div id="msg" class="error"></div>
</div>
<div id="appView" style="display:none;">
    <div class="nav" id="navBar"></div>
    <div id="content"></div>
</div></div>
<script>
let token=localStorage.getItem('token'), role=localStorage.getItem('role');
const API='/api';
async function call(endpoint,method,body){
    const headers={'Content-Type':'application/json'};
    if(token) headers['Authorization']='Bearer '+token;
    const res=await fetch(API+endpoint,{method,headers,body:body?JSON.stringify(body):null});
    const data=await res.json();
    if(!res.ok) throw new Error(data.error||'خطأ');
    return data;
}
async function register(){
    const email=document.getElementById('email').value,pw=document.getElementById('password').value;
    if(!email||!pw){alert('أدخل البريد وكلمة المرور');return;}
    try{await call('/auth/register','POST',{first_name:'مستخدم',last_name:'جديد',email,password:pw,gender:'M'});
    document.getElementById('msg').innerHTML='<span class="success">✅ تم التسجيل، يمكنك الدخول</span>';
    }catch(e){document.getElementById('msg').innerHTML='<span class="error">❌ '+e.message+'</span>';}
}
async function login(){
    const email=document.getElementById('email').value,pw=document.getElementById('password').value;
    try{const data=await call('/auth/login','POST',{email,password:pw});
    token=data.token;role=data.person.role;
    localStorage.setItem('token',token);localStorage.setItem('role',role);
    document.getElementById('loginView').style.display='none';
    document.getElementById('appView').style.display='block';
    renderNav();
    if(role==='admin') showAdminDashboard();
    else showUserDashboard();
    }catch(e){document.getElementById('msg').innerHTML='<span class="error">❌ '+e.message+'</span>';}
}
function logout(){localStorage.clear();location.reload();}
function renderNav(){
    const nav=document.getElementById('navBar');
    if(role==='admin'){
        nav.innerHTML='<button onclick="showAdminDashboard()">📊 لوحة</button><button onclick="showAdminUsers()">👥 مستخدمون</button><button onclick="showAdminCurrencies()">💱 عملات</button><button onclick="showUserDashboard()">💰 محفظتي</button><button onclick="logout()" style="background:#dc2626;">🚪 خروج</button>';
    }else{
        nav.innerHTML='<button onclick="showUserDashboard()">💰 محفظتي</button><button onclick="showUserTransfer()">💸 تحويل</button><button onclick="showUserStocks()">📈 أسهم</button><button onclick="showUserMetals()">🥇 ذهب</button><button onclick="logout()" style="background:#dc2626;">🚪 خروج</button>';
    }
}
async function showAdminDashboard(){
    const stats=await call('/admin/stats','GET');
    document.getElementById('content').innerHTML='<h2>📊 لوحة الإدارة</h2><div class="card"><p>👥 عدد المستخدمين: '+stats.users+'</p><p>💰 إجمالي NCQ: '+stats.totalNCQ+'</p></div>';
}
async function showAdminUsers(){
    const users=await call('/admin/users','GET');
    let html='<h2>👥 إدارة المستخدمين</h2><table border="1" width="100%"><tr><th>الاسم</th><th>البريد</th><th>الدور</th><th>الحالة</th><th>الإجراءات</th></tr>';
    for(const u of users){
        html+='<tr><td>'+u.first_name+' '+u.last_name+'</td><td>'+u.email+'</td><td>'+u.role+'</td><td>'+(u.is_active?'مفعل':'معطل')+'</td><td><button onclick="toggleUser('+u.user_id+')">'+(u.is_active?'تعطيل':'تفعيل')+'</button> <button onclick="changeRole('+u.user_id+',\''+(u.role==='admin'?'member':'admin')+'\')">تحويل إلى '+(u.role==='admin'?'عضو':'مشرف')+'</button></td></tr>';
    }
    html+='</table>';
    document.getElementById('content').innerHTML=html;
}
async function toggleUser(id){await call('/admin/users/'+id+'/toggle','PATCH');showAdminUsers();}
async function changeRole(id,newRole){await call('/admin/users/'+id+'/role','PATCH',{role:newRole});showAdminUsers();}
async function showAdminCurrencies(){
    const currencies=await call('/admin/currencies','GET');
    let html='<h2>💱 العملات</h2><table border="1"><tr><th>الرمز</th><th>الاسم</th><th>المصدر</th><th>الحالة</th></tr>';
    for(const c of currencies){
        html+='<tr><td>'+c.currency_code+'</td><td>'+c.currency_name+'</td><td>'+c.source_type+'</td><td>'+(c.is_active?'نشط':'غير نشط')+'</td></tr>';
    }
    html+='</table><hr><h3>إضافة عملة جديدة</h3><input id="newCode" placeholder="رمز (مثل IQD)"><input id="newName" placeholder="الاسم"><select id="newSource"><option value="manual">يدوي</option><option value="api">API</option></select><input id="newApiUrl" placeholder="رابط API (إن وجد)"><button onclick="addCurrency()">إضافة</button>';
    document.getElementById('content').innerHTML=html;
}
async function addCurrency(){
    const code=document.getElementById('newCode').value.toUpperCase();
    const name=document.getElementById('newName').value;
    const source=document.getElementById('newSource').value;
    const apiUrl=document.getElementById('newApiUrl').value;
    if(!code||!name){alert('الرمز والاسم مطلوبان');return;}
    await call('/admin/currencies','POST',{currency_code:code,currency_name:name,symbol:'',decimal_places:2,source_type:source,api_url:apiUrl});
    alert('تمت الإضافة');showAdminCurrencies();
}
async function showUserDashboard(){
    const assets=await call('/wallet/assets?displayed_only=false','GET');
    let html='<h2>💰 محفظتي</h2><pre>'+JSON.stringify(assets,null,2)+'</pre><button onclick="showUserDisplayedAssets()">إدارة الأصول المعروضة</button>';
    document.getElementById('content').innerHTML=html;
}
function showUserTransfer(){
    document.getElementById('content').innerHTML='<h2>💸 تحويل</h2><input id="toCode" placeholder="الرمز القبلي المستلم"><select id="assetCode"><option value="NCQ">NCQ</option><option value="USD">USD</option></select><input id="amount" type="number" placeholder="المبلغ"><button onclick="doTransfer()">تحويل</button><div id="transferMsg"></div>';
}
async function doTransfer(){
    const to_tribal_code=document.getElementById('toCode').value;
    const asset_code=document.getElementById('assetCode').value;
    const amount=parseFloat(document.getElementById('amount').value);
    try{await call('/transfer','POST',{to_tribal_code,asset_code,amount});
    document.getElementById('transferMsg').innerHTML='<span class="success">✅ تم التحويل</span>';
    showUserDashboard();
    }catch(e){alert(e.message);}
}
async function showUserStocks(){
    const stocks=await call('/stock/available','GET');
    let html='<h2>📈 الأسهم المتاحة</h2><table border="1"><tr><th>السهم</th><th>الشركة</th><th>السعر</th><th>العملة</th><th>الكمية</th><th></th></tr>';
    for(const s of stocks){
        html+='<tr><td>'+s.asset_code+'</td><td>'+s.company_name+'</td><td>'+s.price_per_share+'</td><td>'+s.currency+'</td><td>'+s.available_shares+'</td><td><button onclick="buyStock(\''+s.asset_code+'\')">شراء</button></td></tr>';
    }
    html+='</table>';
    document.getElementById('content').innerHTML=html;
}
async function buyStock(asset_code){
    const qty=prompt('عدد الأسهم:');
    if(!qty) return;
    try{await call('/stock/buy','POST',{asset_code,quantity:parseInt(qty)});
    alert('تم الشراء');showUserStocks();showUserDashboard();
    }catch(e){alert(e.message);}
}
async function showUserMetals(){
    document.getElementById('content').innerHTML='<h2>🥇 شراء/بيع الذهب والفضة</h2><select id="metal"><option value="XAU">ذهب (XAU)</option><option value="XAG">فضة (XAG)</option></select><select id="op"><option value="buy">شراء</option><option value="sell">بيع</option></select><input id="qty" type="number" placeholder="الكمية (أونصة)"><select id="curr"><option value="USD">USD</option><option value="NCQ">NCQ</option></select><button onclick="tradeMetal()">تنفيذ</button><div id="metalMsg"></div>';
}
async function tradeMetal(){
    const metal_code=document.getElementById('metal').value;
    const operation=document.getElementById('op').value;
    const quantity=parseFloat(document.getElementById('qty').value);
    const currency_code=document.getElementById('curr').value;
    try{await call('/trade/metal','POST',{metal_code,currency_code,operation,quantity});
    alert('تمت العملية');showUserDashboard();
    }catch(e){alert(e.message);}
}
async function showUserDisplayedAssets(){
    const displayed=await call('/user/displayed-assets','GET');
    let html='<h2>📋 الأصول المعروضة حالياً</h2><ul>';
    for(const d of displayed) html+='<li>'+d.asset_code+' (ترتيب '+d.display_order+') <button onclick="removeAsset(\''+d.asset_code+'\')">إزالة</button></li>';
    html+='</ul><hr><h3>إضافة أصل جديد</h3><input id="newAssetCode" placeholder="رمز الأصل (مثل XAU)"><button onclick="addDisplayedAsset()">إضافة</button>';
    document.getElementById('content').innerHTML=html;
}
async function removeAsset(code){await call('/user/displayed-assets/'+code,'DELETE');showUserDisplayedAssets();}
async function addDisplayedAsset(){
    const code=document.getElementById('newAssetCode').value.toUpperCase();
    if(!code){alert('أدخل رمز الأصل');return;}
    try{await call('/user/displayed-assets','POST',{asset_code:code});showUserDisplayedAssets();}
    catch(e){alert(e.message);}
}
window.onload=()=>{if(localStorage.getItem('token')) login();};
</script></body></html>
    `);
});

// ==================== تشغيل الخادم ====================
initializeDatabase().then(() => {
    app.listen(PORT, () => console.log(`✅ NCQ Complete Server running on port ${PORT}`));
});