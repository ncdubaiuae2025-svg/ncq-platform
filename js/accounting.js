async function loadAccounting() {
    const container = document.getElementById('accountingPage');
    container.innerHTML = `
        <h2>📊 النظام المحاسبي (قيد التطوير)</h2>
        <div class="card">
            <h3>شجرة الحسابات</h3>
            <pre id="chartTree" style="background:#f1f5f9; padding:10px;">جار التحميل...</pre>
        </div>
        <div class="card">
            <h3>الميزانية العمومية</h3>
            <button id="loadBalanceBtn">عرض الميزانية</button>
            <pre id="balanceSheet"></pre>
        </div>
    `;
    try {
        const accounts = await apiCall('/chart-of-accounts');
        let tree = '';
        accounts.forEach(acc => { tree += `${acc.account_code} - ${acc.account_name}\n`; });
        document.getElementById('chartTree').innerText = tree;
    } catch(e) { document.getElementById('chartTree').innerText = 'لم يتم العثور على حسابات (أضفها لاحقاً)'; }
    document.getElementById('loadBalanceBtn').onclick = async () => {
        try {
            const balances = await apiCall('/account-balance'); // مسار سيضاف في السيرفر لاحقاً
            document.getElementById('balanceSheet').innerText = JSON.stringify(balances, null, 2);
        } catch(e) { document.getElementById('balanceSheet').innerText = 'هذه الخاصية قيد الإعداد'; }
    };
}