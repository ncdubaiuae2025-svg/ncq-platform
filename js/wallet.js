async function loadWallet() {
    const container = document.getElementById('walletPage');
    try {
        const assets = await apiCall('/wallet/assets?displayed_only=false');
        const displayed = await apiCall('/user/displayed-assets');
        const allAssets = assets;
        const displayedCodes = new Set(displayed.map(d => d.asset_code));
        container.innerHTML = `
            <h2>💰 محفظتي (جميع الأصول)</h2>
            <div class="card">
                <table><thead><tr><th>الأصل</th><th>الرصيد</th><th>سعر USD</th><th>القيمة USD</th></tr></thead><tbody id="walletTbody"></tbody></table>
                <button id="refreshWalletBtn">تحديث</button>
            </div>
            <div class="card">
                <h3>➕ إدارة الأصول المعروضة</h3>
                <select id="availableAssetsSelect"></select>
                <button id="addDisplayedAssetBtn">إضافة إلى المعروضات</button>
                <div id="displayedAssetsList"><ul>${displayed.map(d => `<li>${d.asset_code}</li>`).join('')}</ul></div>
            </div>
            <div class="card">
                <h3>💸 تحويل رصيد</h3>
                <input type="text" id="transferToCode" placeholder="الرمز القبلي المستلم">
                <select id="transferAssetCode"><option value="NCQ">NCQ</option><option value="USD">USD</option><option value="SYP">SYP</option></select>
                <input type="number" id="transferAmount" placeholder="المبلغ">
                <button id="transferBtn">تحويل</button>
                <div id="transferResult"></div>
            </div>
        `;
        const tbody = document.getElementById('walletTbody');
        for (const a of allAssets) {
            const row = tbody.insertRow();
            row.insertCell(0).innerText = a.asset_code;
            row.insertCell(1).innerText = a.balance;
            row.insertCell(2).innerText = a.current_price_usd || 'N/A';
            row.insertCell(3).innerText = (a.balance * (a.current_price_usd || 0)).toFixed(2);
        }
        const select = document.getElementById('availableAssetsSelect');
        for (const a of allAssets) {
            if (!displayedCodes.has(a.asset_code)) {
                const opt = document.createElement('option');
                opt.value = a.asset_code;
                opt.innerText = `${a.asset_code} - ${a.asset_name}`;
                select.appendChild(opt);
            }
        }
        document.getElementById('refreshWalletBtn').onclick = loadWallet;
        document.getElementById('addDisplayedAssetBtn').onclick = async () => {
            const asset_code = select.value;
            if (asset_code) {
                await apiCall('/user/displayed-assets', 'POST', { asset_code });
                loadWallet();
            }
        };
        document.getElementById('transferBtn').onclick = async () => {
            const to_tribal_code = document.getElementById('transferToCode').value;
            const asset_code = document.getElementById('transferAssetCode').value;
            const amount = parseFloat(document.getElementById('transferAmount').value);
            try {
                await apiCall('/transfer', 'POST', { to_tribal_code, asset_code, amount });
                document.getElementById('transferResult').innerHTML = '<span class="success">تم التحويل بنجاح</span>';
                loadWallet();
            } catch(e) { alert(e.message); }
        };
    } catch(e) { container.innerHTML = '<div class="card error">خطأ في تحميل المحفظة</div>'; }
}