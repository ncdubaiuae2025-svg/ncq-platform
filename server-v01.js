// ======================================================
// server-v01.js - NCQ Platform API v4.0
// قاعدة البيانات: clan_platform_final (v8.0)
// الخادم: 127.0.0.1:3000
// يتطلب: npm install express pg bcryptjs jsonwebtoken dotenv axios node-cron
// ======================================================
// حل مشكلة CORS للسماح للواجهة بالاتصال
// حل مشكلة CORS للسماح للواجهة بالاتصال

require('dotenv').config();
const express = require('express');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const axios = require('axios');
const cron = require('node-cron');

const app = express();
app.use(express.json());

// ======================================================
// اتصال قاعدة البيانات (clan_platform_final)
// ======================================================
const pool = new Pool({
    host: process.env.DB_HOST || '127.0.0.1',
    port: process.env.DB_PORT || 5432,
    database: process.env.DB_NAME || 'clan_platform_final',
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD || 'clan12',
});
// ======================================================
// دوال مساعدة
// ======================================================
const verifyToken = (req, res, next) => {
    const token = req.headers['authorization']?.split(' ')[1];
    if (!token) return res.status(401).json({ error: 'Unauthorized' });
    try {
        req.user = jwt.verify(token, process.env.JWT_SECRET);
        next();
    } catch { res.status(401).json({ error: 'Invalid token' }); }
};

const requireAdmin = (req, res, next) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    next();
};

const getCurrentTribalCode = async (personId) => {
    const res = await pool.query(`SELECT tribal_code FROM tribal_timeline WHERE person_id = $1 AND valid_until IS NULL`, [personId]);
    return res.rows[0]?.tribal_code || null;
};

// توليد entity_code (مبسط، يمكن تحسينه لاحقاً)
async function generateEntityCode(entityTypeId, sectorId = null) {
    const typeRes = await pool.query(`SELECT type_code FROM entity_types WHERE entity_type_id = $1`, [entityTypeId]);
    let prefix = typeRes.rows[0]?.type_code?.toUpperCase().slice(0, 4) || 'ENT';
    if (sectorId) {
        const sectorRes = await pool.query(`SELECT sector_code FROM entity_sectors WHERE sector_id = $1`, [sectorId]);
        if (sectorRes.rows[0]) prefix = `${prefix}.${sectorRes.rows[0].sector_code}`;
    }
    const seqRes = await pool.query(
        `SELECT COALESCE(MAX(CAST(split_part(entity_code, '.', 3) AS INTEGER)), 0) + 1 AS next_seq FROM entities WHERE entity_code LIKE $1`,
        [`NCQ.${prefix}.%`]
    );
    const seq = seqRes.rows[0].next_seq;
    return `NCQ.${prefix}.${String(seq).padStart(5, '0')}`;
}

// ======================================================
// 1. تسجيل مستخدم جديد (مع محفظة متعددة الأصول)
// ======================================================
app.post('/api/auth/register', async (req, res) => {
    const { first_name, middle_name, last_name, mother_name, nickname, gender, date_of_birth, phone, email, password, national_id, marital_status = 'single' } = req.body;
    if (!first_name || !last_name || !email || !password) return res.status(400).json({ error: 'Missing required fields' });
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        // إدراج شخص
        const personRes = await client.query(
            `INSERT INTO persons (first_name, middle_name, last_name, mother_name, nickname, gender, date_of_birth, phone, email, national_id, marital_status)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING person_id`,
            [first_name, middle_name, last_name, mother_name, nickname, gender, date_of_birth, phone, email, national_id, marital_status]
        );
        const personId = personRes.rows[0].person_id;
        // إنشاء مستخدم
        const hashed = await bcrypt.hash(password, 10);
        const userRes = await client.query(
            `INSERT INTO users (person_id, email, password_hash, role) VALUES ($1,$2,$3,'member') RETURNING user_id`,
            [personId, email, hashed]
        );
        const userId = userRes.rows[0].user_id;
        // إنشاء كيان شخصي (entity_type='person')
        const entityTypeRes = await client.query(`SELECT entity_type_id FROM entity_types WHERE type_code='person'`);
        const entityTypeId = entityTypeRes.rows[0].entity_type_id;
        const entityCode = await generateEntityCode(entityTypeId);
        await client.query(
            `INSERT INTO entities (entity_type_id, person_id, name, entity_code, is_active) VALUES ($1,$2,$3,$4,true)`,
            [entityTypeId, personId, `${first_name} ${last_name}`, entityCode]
        );
        // إنشاء محفظة متعددة الأصول (رصيد صفر لكل الأصول الأساسية)
        // الأصول الأساسية الثلاثة لكل مستخدم جديد (NCQ, USD, SYP)
        await client.query(
            `INSERT INTO wallet_assets (person_id, asset_code, balance)
             SELECT $1, asset_code, 0 FROM assets_base WHERE asset_code IN ('NCQ', 'USD', 'SYP')
             ON CONFLICT DO NOTHING`,
            [personId]
        );
        // إضافة الأصول المعروضة افتراضياً للمستخدم
        await client.query(
            `INSERT INTO user_displayed_assets (user_id, asset_code, display_order)
             VALUES ($1, 'NCQ', 0), ($1, 'USD', 1), ($1, 'SYP', 2)
             ON CONFLICT DO NOTHING`,
            [userId]
        );
        await client.query('COMMIT');
        const tribalCode = await getCurrentTribalCode(personId);
        res.status(201).json({
            message: 'Registered',
            person: { tribal_code: tribalCode, full_name: `${first_name} ${last_name}` }
        });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error(err);
        res.status(500).json({ error: err.message });
    } finally { client.release(); }
});

// ======================================================
// 2. تسجيل الدخول
// ======================================================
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
        const tribalCode = await getCurrentTribalCode(user.person_id);
        const token = jwt.sign(
            { user_id: user.user_id, person_id: user.person_id, tribal_code: tribalCode, role: user.role },
            process.env.JWT_SECRET,
            { expiresIn: '7d' }
        );
        res.json({ token, person: { tribal_code: tribalCode, full_name: `${user.first_name} ${user.last_name}` } });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// ======================================================
// 3. البحث (tribal_code, الاسم, national_id للمشرف)
// ======================================================
app.get('/api/search/by-tribal-code/:code', async (req, res) => {
    const { code } = req.params;
    const result = await pool.query(
        `SELECT p.first_name, p.last_name, p.nickname, tt.tribal_code
         FROM persons p JOIN tribal_timeline tt ON p.person_id = tt.person_id
         WHERE tt.tribal_code = $1 AND tt.valid_until IS NULL`,
        [code]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Not found' });
    res.json(result.rows[0]);
});

app.get('/api/search/by-name', async (req, res) => {
    const { q, father_name, region, limit = 50 } = req.query;
    if (!q) return res.status(400).json({ error: 'Missing q' });
    let sql = `
        SELECT p.first_name, p.last_name, p.middle_name, p.nickname, tt.tribal_code
        FROM persons p JOIN tribal_timeline tt ON p.person_id = tt.person_id
        WHERE tt.valid_until IS NULL AND (p.first_name ILIKE $1 OR p.last_name ILIKE $1)
    `;
    const params = [`%${q}%`];
    let idx = 2;
    if (father_name) {
        sql += ` AND p.middle_name ILIKE $${idx}`;
        params.push(`%${father_name}%`);
        idx++;
    }
    if (region) {
        sql += ` AND p.last_known_location_id IN (SELECT location_id FROM locations WHERE location_name ILIKE $${idx})`;
        params.push(`%${region}%`);
        idx++;
    }
    sql += ` LIMIT $${idx}`;
    params.push(parseInt(limit) + 1);
    const result = await pool.query(sql, params);
    const exceeded = result.rows.length > limit;
    const rows = exceeded ? result.rows.slice(0, limit) : result.rows;
    res.json({ exceeded: exceeded ? `النتائج تجاوزت ${limit}` : false, results: rows });
});

app.get('/api/admin/search/by-national-id/:id', verifyToken, requireAdmin, async (req, res) => {
    const result = await pool.query(
        `SELECT p.*, tt.tribal_code FROM persons p
         LEFT JOIN tribal_timeline tt ON p.person_id = tt.person_id AND tt.valid_until IS NULL
         WHERE p.national_id = $1`,
        [req.params.id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Not found' });
    res.json(result.rows[0]);
});

// ======================================================
// 4. الملف الشخصي للمستخدم الحالي
// ======================================================
app.get('/api/profile', verifyToken, async (req, res) => {
    const result = await pool.query(
        `SELECT p.first_name, p.last_name, p.middle_name, p.nickname, p.gender, p.date_of_birth, p.marital_status, p.phone, p.email,
                (SELECT tribal_code FROM tribal_timeline WHERE person_id = p.person_id AND valid_until IS NULL) AS tribal_code
         FROM persons p WHERE p.person_id = $1`,
        [req.user.person_id]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Profile not found' });
    res.json(result.rows[0]);
});

// ======================================================
// 5. إدارة الأصول المعروضة للمستخدم
// ======================================================
app.get('/api/user/displayed-assets', verifyToken, async (req, res) => {
    const result = await pool.query(
        `SELECT da.asset_code, a.asset_name, da.display_order
         FROM user_displayed_assets da
         JOIN assets_base a ON da.asset_code = a.asset_code
         WHERE da.user_id = $1
         ORDER BY da.display_order`,
        [req.user.user_id]
    );
    res.json(result.rows);
});

app.post('/api/user/displayed-assets', verifyToken, async (req, res) => {
    const { asset_code } = req.body;
    const asset = await pool.query(`SELECT 1 FROM assets_base WHERE asset_code = $1`, [asset_code]);
    if (asset.rows.length === 0) return res.status(400).json({ error: 'Invalid asset' });
    await pool.query(
        `INSERT INTO user_displayed_assets (user_id, asset_code, display_order)
         VALUES ($1, $2, (SELECT COALESCE(MAX(display_order), 0) + 1 FROM user_displayed_assets WHERE user_id = $1))
         ON CONFLICT DO NOTHING`,
        [req.user.user_id, asset_code]
    );
    res.json({ message: 'Asset added to display list' });
});

app.delete('/api/user/displayed-assets/:asset_code', verifyToken, async (req, res) => {
    await pool.query(`DELETE FROM user_displayed_assets WHERE user_id = $1 AND asset_code = $2`, [req.user.user_id, req.params.asset_code]);
    res.json({ message: 'Asset removed from display list' });
});

app.patch('/api/user/displayed-assets/reorder', verifyToken, async (req, res) => {
    const { ordered_codes } = req.body;
    if (!Array.isArray(ordered_codes)) return res.status(400).json({ error: 'ordered_codes must be an array' });
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        for (let i = 0; i < ordered_codes.length; i++) {
            await client.query(
                `UPDATE user_displayed_assets SET display_order = $1 WHERE user_id = $2 AND asset_code = $3`,
                [i, req.user.user_id, ordered_codes[i]]
            );
        }
        await client.query('COMMIT');
        res.json({ message: 'Order updated' });
    } catch (err) {
        await client.query('ROLLBACK');
        res.status(500).json({ error: err.message });
    } finally { client.release(); }
});

// ======================================================
// 6. المحفظة (عرض أرصدة الأصول)
// ======================================================
app.get('/api/wallet/assets', verifyToken, async (req, res) => {
    const { displayed_only = 'true' } = req.query;
    let query = `
        SELECT wa.asset_code, ab.asset_name, wa.balance,
               (SELECT price FROM asset_prices WHERE asset_code = wa.asset_code AND currency = 'USD' AND effective_date = CURRENT_DATE) AS current_price_usd
        FROM wallet_assets wa
        JOIN assets_base ab ON wa.asset_code = ab.asset_code
        WHERE wa.person_id = $1
    `;
    const params = [req.user.person_id];
    if (displayed_only === 'true') {
        query += ` AND wa.asset_code IN (SELECT asset_code FROM user_displayed_assets WHERE user_id = $2)`;
        params.push(req.user.user_id);
    }
    const result = await pool.query(query, params);
    res.json(result.rows);
});

app.get('/api/wallet/asset/:asset_code', verifyToken, async (req, res) => {
    const { asset_code } = req.params;
    const result = await pool.query(
        `SELECT balance FROM wallet_assets WHERE person_id = $1 AND asset_code = $2`,
        [req.user.person_id, asset_code]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Asset not found in wallet' });
    res.json({ asset_code, balance: result.rows[0].balance });
});

// ======================================================
// 7. تحويل رصيد بين مستخدمين (باستخدام tribal_code)
// ======================================================
app.post('/api/transfer', verifyToken, async (req, res) => {
    const { to_tribal_code, asset_code, amount } = req.body;
    if (!to_tribal_code || !asset_code || amount <= 0) return res.status(400).json({ error: 'Invalid data' });
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const recipient = await client.query(
            `SELECT person_id FROM tribal_timeline WHERE tribal_code = $1 AND valid_until IS NULL`,
            [to_tribal_code]
        );
        if (recipient.rows.length === 0) return res.status(404).json({ error: 'Recipient not found' });
        const toPersonId = recipient.rows[0].person_id;
        const fromPersonId = req.user.person_id;
        // التحقق من رصيد المرسل
        const senderBalance = await client.query(
            `SELECT balance FROM wallet_assets WHERE person_id = $1 AND asset_code = $2 FOR UPDATE`,
            [fromPersonId, asset_code]
        );
        if (senderBalance.rows.length === 0 || senderBalance.rows[0].balance < amount)
            return res.status(400).json({ error: 'Insufficient balance' });
        // الخصم والإضافة
        await client.query(
            `UPDATE wallet_assets SET balance = balance - $1 WHERE person_id = $2 AND asset_code = $3`,
            [amount, fromPersonId, asset_code]
        );
        await client.query(
            `INSERT INTO wallet_assets (person_id, asset_code, balance) VALUES ($1, $2, $3)
             ON CONFLICT (person_id, asset_code) DO UPDATE SET balance = wallet_assets.balance + EXCLUDED.balance`,
            [toPersonId, asset_code, amount]
        );
        // تسجيل المعاملة المالية
        await client.query(
            `INSERT INTO financial_transactions (from_person_id, to_person_id, amount, transaction_type, status, currency)
             VALUES ($1, $2, $3, 'transfer', 'completed', $4)`,
            [fromPersonId, toPersonId, amount, asset_code]
        );
        await client.query('COMMIT');
        res.json({ message: 'Transfer successful', amount, asset_code });
    } catch (err) {
        await client.query('ROLLBACK');
        res.status(500).json({ error: err.message });
    } finally { client.release(); }
});

// ======================================================
// 8. إدارة الكيانات (شركات، فروع، معامل)
// ======================================================
app.post('/api/entities', verifyToken, async (req, res) => {
    const { entity_type_code, sector_code, name, legal_name, tax_number, registration_number, sect_id, default_country_code, manufacturer_code, parent_entity_id } = req.body;
    try {
        const typeRes = await pool.query(`SELECT entity_type_id FROM entity_types WHERE type_code = $1`, [entity_type_code]);
        if (typeRes.rows.length === 0) return res.status(400).json({ error: 'Invalid entity type' });
        const entity_type_id = typeRes.rows[0].entity_type_id;
        let sector_id = null;
        if (sector_code) {
            const sectorRes = await pool.query(`SELECT sector_id FROM entity_sectors WHERE sector_code = $1`, [sector_code]);
            if (sectorRes.rows.length === 0) return res.status(400).json({ error: 'Invalid sector code' });
            sector_id = sectorRes.rows[0].sector_id;
        }
        const entityCode = await generateEntityCode(entity_type_id, sector_id);
        const result = await pool.query(
            `INSERT INTO entities (entity_type_id, sector_id, person_id, parent_entity_id, name, legal_name, tax_number, registration_number, sect_id, default_country_code, manufacturer_code, entity_code, is_active)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, true)
             RETURNING entity_code, name`,
            [entity_type_id, sector_id, req.user.person_id, parent_entity_id, name, legal_name, tax_number, registration_number, sect_id, default_country_code, manufacturer_code, entityCode]
        );
        res.status(201).json({ entity: { code: result.rows[0].entity_code, name: result.rows[0].name } });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// ======================================================
// 9. إدارة المنتجات والدفعات والبيع (مختصر)
// ======================================================
app.post('/api/products', verifyToken, async (req, res) => {
    const { gtin, name, category, unit, manufacturer_entity_id, country_of_origin_code, default_price, requires_prescription } = req.body;
    try {
        const skuRes = await pool.query(`SELECT generate_item_sku($1, $2) AS sku`, [manufacturer_entity_id, gtin || null]);
        const sku = skuRes.rows[0].sku;
        const result = await pool.query(
            `INSERT INTO inventory_items (sku, gtin, name, category, unit, manufacturer_entity_id, country_of_origin_code, default_price, requires_prescription)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING item_id, sku, name`,
            [sku, gtin, name, category, unit, manufacturer_entity_id, country_of_origin_code, default_price, requires_prescription]
        );
        res.status(201).json(result.rows[0]);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/batches', verifyToken, async (req, res) => {
    const { item_id, manufacturer_entity_id, producing_branch_id, location_id, batch_number, production_date, expiry_date, quantity_produced, unit, license_reference } = req.body;
    try {
        const itemRes = await pool.query(`SELECT sku FROM inventory_items WHERE item_id = $1`, [item_id]);
        if (itemRes.rows.length === 0) return res.status(404).json({ error: 'Item not found' });
        const itemSku = itemRes.rows[0].sku;
        const codeRes = await pool.query(`SELECT generate_internal_batch_code($1, $2, $3, NULL) AS code`, [itemSku, producing_branch_id, production_date]);
        const internal_batch_code = codeRes.rows[0].code;
        const result = await pool.query(
            `INSERT INTO batches (item_id, manufacturer_entity_id, producing_branch_id, location_id, batch_number, internal_batch_code, production_date, expiry_date, quantity_produced, unit, license_reference)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING batch_id, batch_number, internal_batch_code`,
            [item_id, manufacturer_entity_id, producing_branch_id, location_id, batch_number, internal_batch_code, production_date, expiry_date, quantity_produced, unit, license_reference]
        );
        await pool.query(
            `INSERT INTO inventory_balances (item_id, entity_id, location_id, quantity) VALUES ($1,$2,$3,$4)
             ON CONFLICT (item_id, entity_id, location_id) DO UPDATE SET quantity = inventory_balances.quantity + EXCLUDED.quantity`,
            [item_id, producing_branch_id, location_id, quantity_produced]
        );
        res.status(201).json(result.rows[0]);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/sell', verifyToken, async (req, res) => {
    const { from_entity_id, to_entity_id, items, transaction_date, currency = 'USD' } = req.body;
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const periodRes = await client.query(`SELECT period_id FROM fiscal_periods WHERE entity_id IS NULL AND status = 'open' LIMIT 1`);
        if (periodRes.rows.length === 0) throw new Error('No open fiscal period');
        const period_id = periodRes.rows[0].period_id;
        let total = 0;
        for (const it of items) total += it.quantity * it.unit_price;
        const transRes = await client.query(
            `INSERT INTO transactions (transaction_type, from_entity_id, to_entity_id, transaction_date, period_id, total_amount, currency, status)
             VALUES ('sale', $1, $2, $3, $4, $5, $6, 'posted') RETURNING transaction_id`,
            [from_entity_id, to_entity_id, transaction_date, period_id, total, currency]
        );
        const transaction_id = transRes.rows[0].transaction_id;
        for (const it of items) {
            await client.query(`INSERT INTO transaction_lines (transaction_id, item_id, batch_id, quantity, unit_price) VALUES ($1,$2,$3,$4,$5)`, [transaction_id, it.item_id, it.batch_id, it.quantity, it.unit_price]);
            await client.query(`UPDATE inventory_balances SET quantity = quantity - $1 WHERE item_id = $2 AND entity_id = $3`, [it.quantity, it.item_id, from_entity_id]);
        }
        // تحديث المحافظ إذا كان الكيان مرتبط بشخص
        const fromPerson = await client.query(`SELECT person_id FROM entities WHERE entity_id = $1`, [from_entity_id]);
        const toPerson = await client.query(`SELECT person_id FROM entities WHERE entity_id = $1`, [to_entity_id]);
        if (fromPerson.rows[0]?.person_id && toPerson.rows[0]?.person_id) {
            await client.query(
                `INSERT INTO financial_transactions (from_person_id, to_person_id, amount, transaction_type, status, currency)
                 VALUES ($1,$2,$3,'sale','completed',$4)`,
                [fromPerson.rows[0].person_id, toPerson.rows[0].person_id, total, currency]
            );
            await client.query(
                `UPDATE wallet_assets SET balance = balance - $1 WHERE person_id = $2 AND asset_code = $3`,
                [total, fromPerson.rows[0].person_id, currency]
            );
            await client.query(
                `INSERT INTO wallet_assets (person_id, asset_code, balance) VALUES ($1, $2, $3)
                 ON CONFLICT (person_id, asset_code) DO UPDATE SET balance = wallet_assets.balance + EXCLUDED.balance`,
                [toPerson.rows[0].person_id, currency, total]
            );
        }
        await client.query('COMMIT');
        res.json({ transaction_id, total_amount: total, status: 'completed' });
    } catch (err) {
        await client.query('ROLLBACK');
        res.status(500).json({ error: err.message });
    } finally { client.release(); }
});

app.get('/api/product/lookup', async (req, res) => {
    const { gtin, batch_number } = req.query;
    if (!gtin || !batch_number) return res.status(400).json({ error: 'Missing gtin or batch_number' });
    const result = await pool.query(
        `SELECT i.sku, i.gtin, i.name, i.category, i.unit, i.requires_prescription,
                b.batch_number, b.internal_batch_code, b.production_date, b.expiry_date, b.quantity_produced,
                e.name AS manufacturer_name, e2.name AS branch_name, l.location_name
         FROM inventory_items i
         JOIN batches b ON i.item_id = b.item_id
         JOIN entities e ON i.manufacturer_entity_id = e.entity_id
         JOIN entities e2 ON b.producing_branch_id = e2.entity_id
         LEFT JOIN locations l ON b.location_id = l.location_id
         WHERE i.gtin = $1 AND b.batch_number = $2`,
        [gtin, batch_number]
    );
    if (result.rows.length === 0) return res.status(404).json({ error: 'Product not found' });
    res.json(result.rows[0]);
});

// ======================================================
// 10. شراء وبيع الذهب والفضة (تحويل من/إلى عملة)
// ======================================================
app.post('/api/trade/metal', verifyToken, async (req, res) => {
    const { metal_code, currency_code, operation, quantity } = req.body; // metal_code: XAU/XAG, operation: buy/sell, quantity: عدد الأونصات
    if (!['XAU', 'XAG'].includes(metal_code)) return res.status(400).json({ error: 'Invalid metal code' });
    if (!['buy', 'sell'].includes(operation)) return res.status(400).json({ error: 'Operation must be buy or sell' });
    if (quantity <= 0) return res.status(400).json({ error: 'Quantity must be positive' });
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        // الحصول على سعر المعدن بالعملة المطلوبة لليوم
        const priceRes = await client.query(
            `SELECT price FROM asset_prices WHERE asset_code = $1 AND currency = $2 AND effective_date = CURRENT_DATE`,
            [metal_code, currency_code]
        );
        if (priceRes.rows.length === 0) return res.status(400).json({ error: 'Price not available for today' });
        const price = priceRes.rows[0].price;
        const totalCost = quantity * price;
        const personId = req.user.person_id;
        if (operation === 'buy') {
            // التحقق من رصيد العملة
            const currencyBalance = await client.query(
                `SELECT balance FROM wallet_assets WHERE person_id = $1 AND asset_code = $2 FOR UPDATE`,
                [personId, currency_code]
            );
            if (currencyBalance.rows.length === 0 || currencyBalance.rows[0].balance < totalCost)
                return res.status(400).json({ error: 'Insufficient currency balance' });
            // خصم العملة
            await client.query(
                `UPDATE wallet_assets SET balance = balance - $1 WHERE person_id = $2 AND asset_code = $3`,
                [totalCost, personId, currency_code]
            );
            // إضافة المعدن
            await client.query(
                `INSERT INTO wallet_assets (person_id, asset_code, balance) VALUES ($1, $2, $3)
                 ON CONFLICT (person_id, asset_code) DO UPDATE SET balance = wallet_assets.balance + EXCLUDED.balance`,
                [personId, metal_code, quantity]
            );
        } else { // sell
            const metalBalance = await client.query(
                `SELECT balance FROM wallet_assets WHERE person_id = $1 AND asset_code = $2 FOR UPDATE`,
                [personId, metal_code]
            );
            if (metalBalance.rows.length === 0 || metalBalance.rows[0].balance < quantity)
                return res.status(400).json({ error: 'Insufficient metal balance' });
            await client.query(
                `UPDATE wallet_assets SET balance = balance - $1 WHERE person_id = $2 AND asset_code = $3`,
                [quantity, personId, metal_code]
            );
            await client.query(
                `INSERT INTO wallet_assets (person_id, asset_code, balance) VALUES ($1, $2, $3)
                 ON CONFLICT (person_id, asset_code) DO UPDATE SET balance = wallet_assets.balance + EXCLUDED.balance`,
                [personId, currency_code, totalCost]
            );
        }
        await client.query('COMMIT');
        res.json({ message: `${operation} ${quantity} ${metal_code} completed`, total_cost: totalCost, currency: currency_code });
    } catch (err) {
        await client.query('ROLLBACK');
        res.status(500).json({ error: err.message });
    } finally { client.release(); }
});

// ======================================================
// 11. إدارة الأسهم (إصدار، شراء، عرض)
// ======================================================
app.post('/api/stock/issuance', verifyToken, async (req, res) => {
    const { company_entity_id, asset_code, total_shares, price_per_share, currency } = req.body;
    // التحقق من أن المستخدم هو مالك الشركة أو مجلس الأمناء (تبسيط: نسمح للمشرف فقط)
    const userEntity = await pool.query(`SELECT entity_id FROM entities WHERE person_id = $1 AND entity_type_id = (SELECT entity_type_id FROM entity_types WHERE type_code='company')`, [req.user.person_id]);
    if (userEntity.rows.length === 0 && req.user.role !== 'admin')
        return res.status(403).json({ error: 'Only company owner or admin can issue shares' });
    try {
        // إنشاء أصل جديد للسهم إذا لم يكن موجوداً
        await pool.query(
            `INSERT INTO assets_base (asset_code, asset_name, category_id, issuer_entity_id, is_tradable, is_basic_share)
             VALUES ($1, $2, (SELECT category_id FROM asset_categories WHERE category_name='stock'), $3, true, true)
             ON CONFLICT (asset_code) DO NOTHING`,
            [asset_code, `Shares of ${company_entity_id}`, company_entity_id]
        );
        await pool.query(
            `INSERT INTO stock_issuance (company_entity_id, asset_code, total_shares, available_shares, price_per_share, currency, status)
             VALUES ($1, $2, $3, $3, $4, $5, 'active')
             ON CONFLICT (asset_code) DO UPDATE SET total_shares = EXCLUDED.total_shares, available_shares = EXCLUDED.available_shares, price_per_share = EXCLUDED.price_per_share, currency = EXCLUDED.currency`,
            [company_entity_id, asset_code, total_shares, price_per_share, currency]
        );
        res.status(201).json({ message: 'Stock issuance created', asset_code });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/stock/buy', verifyToken, async (req, res) => {
    const { asset_code, quantity } = req.body;
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const issuance = await client.query(
            `SELECT * FROM stock_issuance WHERE asset_code = $1 AND status = 'active' AND available_shares >= $2 FOR UPDATE`,
            [asset_code, quantity]
        );
        if (issuance.rows.length === 0) return res.status(400).json({ error: 'Not enough shares available' });
        const { company_entity_id, price_per_share, currency } = issuance.rows[0];
        const totalCost = quantity * price_per_share;
        const buyerId = req.user.person_id;
        const buyerBalance = await client.query(`SELECT balance FROM wallet_assets WHERE person_id = $1 AND asset_code = $2 FOR UPDATE`, [buyerId, currency]);
        if (buyerBalance.rows.length === 0 || buyerBalance.rows[0].balance < totalCost)
            return res.status(400).json({ error: 'Insufficient currency balance' });
        // خصم العملة
        await client.query(`UPDATE wallet_assets SET balance = balance - $1 WHERE person_id = $2 AND asset_code = $3`, [totalCost, buyerId, currency]);
        // إضافة السهم إلى محفظة المشتري
        await client.query(
            `INSERT INTO wallet_assets (person_id, asset_code, balance) VALUES ($1, $2, $3)
             ON CONFLICT (person_id, asset_code) DO UPDATE SET balance = wallet_assets.balance + EXCLUDED.balance`,
            [buyerId, asset_code, quantity]
        );
        // تقليل الأسهم المتاحة
        await client.query(`UPDATE stock_issuance SET available_shares = available_shares - $1 WHERE asset_code = $2`, [quantity, asset_code]);
        await client.query('COMMIT');
        res.json({ message: `Bought ${quantity} shares of ${asset_code}`, total_cost: totalCost });
    } catch (err) {
        await client.query('ROLLBACK');
        res.status(500).json({ error: err.message });
    } finally { client.release(); }
});

app.get('/api/stock/available', async (req, res) => {
    const result = await pool.query(
        `SELECT s.asset_code, a.asset_name, s.company_entity_id, e.name AS company_name, s.available_shares, s.price_per_share, s.currency
         FROM stock_issuance s
         JOIN assets_base a ON s.asset_code = a.asset_code
         JOIN entities e ON s.company_entity_id = e.entity_id
         WHERE s.status = 'active' AND s.available_shares > 0`
    );
    res.json(result.rows);
});

// ======================================================
// 12. إدارة أسعار الصرف (يدوي للمشرف وتلقائي)
// ======================================================
app.post('/api/admin/exchange-rate/manual', verifyToken, requireAdmin, async (req, res) => {
    const { from_currency, to_currency, rate } = req.body;
    await pool.query(
        `INSERT INTO exchange_rates (from_currency, to_currency, rate, effective_date, source, updated_by)
         VALUES ($1, $2, $3, CURRENT_DATE, 'manual', $4)
         ON CONFLICT (from_currency, to_currency, effective_date) DO UPDATE SET rate = EXCLUDED.rate, updated_at = NOW(), updated_by = EXCLUDED.updated_by`,
        [from_currency, to_currency, rate, req.user.person_id]
    );
    res.json({ message: 'Exchange rate updated manually' });
});

app.post('/api/admin/asset-price', verifyToken, requireAdmin, async (req, res) => {
    const { asset_code, currency, price } = req.body;
    await pool.query(
        `INSERT INTO asset_prices (asset_code, currency, price, effective_date, source, updated_by)
         VALUES ($1, $2, $3, CURRENT_DATE, 'manual', $4)
         ON CONFLICT (asset_code, currency, effective_date) DO UPDATE SET price = EXCLUDED.price`,
        [asset_code, currency, price, req.user.person_id]
    );
    res.json({ message: 'Asset price updated' });
});

// تحديث تلقائي للأسعار العالمية (كل ساعة)
async function updateGlobalRates() {
    try {
        const response = await axios.get('https://api.frankfurter.app/latest?from=USD', { timeout: 10000 });
        const rates = response.data.rates;
        // جلب قائمة العملات الموجودة في جدول currencies
        const existingCurrencies = await pool.query(`SELECT currency_code FROM currencies WHERE is_active = true`);
        const existingSet = new Set(existingCurrencies.rows.map(r => r.currency_code));
        for (const [to, rate] of Object.entries(rates)) {
            if (to === 'USD') continue;
            // فقط إذا كانت العملة موجودة في قاعدة البيانات
            if (existingSet.has(to)) {
                await pool.query(
                    `INSERT INTO exchange_rates (from_currency, to_currency, rate, effective_date, source)
                     VALUES ('USD', $1, $2, CURRENT_DATE, 'api')
                     ON CONFLICT (from_currency, to_currency, effective_date) DO UPDATE SET rate = EXCLUDED.rate, updated_at = NOW()`,
                    [to, rate]
                );
            }
        }
        console.log('[RATES] Updated global rates for existing currencies');
    } catch (err) { console.error('[RATES] Error:', err.message); }
}
// جدولة التحديث كل ساعة
cron.schedule('0 * * * *', updateGlobalRates);
updateGlobalRates(); // تحديث فوري عند بدء الخادم

// ======================================================
// 13. إحصائيات المستويات القبلية
// ======================================================
app.get('/api/statistics/tribal/:level_code', verifyToken, async (req, res) => {
    const { level_code } = req.params;
    const result = await pool.query(
        `SELECT COUNT(DISTINCT tt.person_id) AS total,
                COUNT(DISTINCT CASE WHEN p.is_deceased = false THEN p.person_id END) AS alive,
                COUNT(DISTINCT CASE WHEN u.is_active = true THEN u.person_id END) AS active
         FROM tribal_timeline tt
         JOIN persons p ON tt.person_id = p.person_id
         LEFT JOIN users u ON p.person_id = u.person_id
         WHERE tt.tribal_code LIKE 'NCQ.' || $1 || '.%' AND tt.valid_until IS NULL`,
        [level_code]
    );
    res.json({ level_code, ...result.rows[0] });
});

// ======================================================
// تشغيل الخادم
// ======================================================
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`✅ NCQ API v4.0 running on http://127.0.0.1:${PORT}`));