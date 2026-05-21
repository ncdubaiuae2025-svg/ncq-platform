async function loadAssets() {
    const container = document.getElementById('assetsPage');
    container.innerHTML = `
        <h2>🥇 الأصول والأسهم</h2>
        <div class="card">
            <h3>شراء/بيع الذهب والفضة</h3>
            <select id="metalSelect"><option value="XAU">ذهب (XAU)</option><option value="XAG">فضة (XAG)</option></select>
            <select id="metalOperation"><option value="buy">شراء</option><option value="sell">بيع</option></select>
            <input type="number" id="metalQuantity" placeholder="الكمية (أونصة)">
            <select id="metalCurrency"><option value="USD">USD</option><option value="NCQ">NCQ</option><option value="SYP">SYP</option></select>
            <button id="tradeMetalBtn">تنفيذ</button>
            <div id="metalResult"></div>
        </div>
        <div class="card">
            <h3>الأسهم المتاحة للشراء</h3>
            <table><thead><tr><th>السهم</th><th>الشركة</th><th>السعر</th><th>العملة</th><th>الكمية</th><th></th></tr></thead><tbody id="stocksTbody"></tbody></table>
        </div>
        <div class="card">
            <h3>إصدار أسهم (للمشرف/صاحب الشركة)</h3>
            <input type="text" id="stockAssetCode" placeholder="رمز السهم (مثل STK001)">
            <input type="number" id="stockTotalShares" placeholder="عدد الأسهم">
            <input type="number" id="stockPrice" placeholder="سعر السهم">
            <select id="stockCurrency"><option value="USD">USD</option><option value="NCQ">NCQ</option></select>
            <button id="issueStockBtn">إصدار</button>
        </div>
    `;
    await loadStocksTable();
    document.getElementById('tradeMetalBtn').onclick = tradeMetal;
    document.getElementById('issueStockBtn').onclick = issueStock;
}

async function loadStocksTable() {
    try {
        const stocks = await apiCall('/stock/available');
        const tbody = document.getElementById('stocksTbody');
        tbody.innerHTML = '';
        for (const s of stocks) {
            const row = tbody.insertRow();
            row.insertCell(0).innerText = s.asset_code;
            row.insertCell(1).innerText = s.company_name;
            row.insertCell(2).innerText = s.price_per_share;
            row.insertCell(3).innerText = s.currency;
            row.insertCell(4).innerText = s.available_shares;
            const btn = document.createElement('button');
            btn.innerText = 'شراء';
            btn.onclick = () => buyStock(s.asset_code);
            row.insertCell(5).appendChild(btn);
        }
    } catch(e) { console.error(e); }
}

async function tradeMetal() {
    const metal_code = document.getElementById('metalSelect').value;
    const operation = document.getElementById('metalOperation').value;
    const quantity = parseFloat(document.getElementById('metalQuantity').value);
    const currency_code = document.getElementById('metalCurrency').value;
    try {
        const res = await apiCall('/trade/metal', 'POST', { metal_code, currency_code, operation, quantity });
        document.getElementById('metalResult').innerHTML = `<span class="success">${res.message}</span>`;
        if (typeof loadWallet === 'function') loadWallet();
    } catch(e) { alert(e.message); }
}

async function buyStock(asset_code) {
    const quantity = prompt('عدد الأسهم المراد شراؤها:');
    if (!quantity) return;
    try {
        await apiCall('/stock/buy', 'POST', { asset_code, quantity: parseInt(quantity) });
        alert('تم الشراء بنجاح');
        loadStocksTable();
        if (typeof loadWallet === 'function') loadWallet();
    } catch(e) { alert(e.message); }
}

async function issueStock() {
    const asset_code = document.getElementById('stockAssetCode').value;
    const total_shares = parseInt(document.getElementById('stockTotalShares').value);
    const price_per_share = parseFloat(document.getElementById('stockPrice').value);
    const currency = document.getElementById('stockCurrency').value;
    const company_entity_id = prompt('معرّف الشركة المصدرة (entity_id):');
    if (!company_entity_id) return;
    try {
        await apiCall('/stock/issuance', 'POST', { company_entity_id, asset_code, total_shares, price_per_share, currency });
        alert('تم إصدار الأسهم');
        loadStocksTable();
    } catch(e) { alert(e.message); }
}