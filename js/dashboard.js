async function loadDashboard() {
    const container = document.getElementById('dashboardPage');
    try {
        const profile = await apiCall('/profile');
        const wallet = await apiCall('/wallet/assets?displayed_only=true');
        const preview = wallet.slice(0,3).map(w => `${w.asset_code}: ${w.balance}`).join('<br>');
        container.innerHTML = `
            <h2>🏠 لوحة التحكم</h2>
            <div class="flex-row">
                <div class="card"><h3>👤 معلوماتي</h3>
                    <p><strong>الرمز القبلي:</strong> ${profile.tribal_code || ''}</p>
                    <p><strong>الاسم:</strong> ${profile.first_name || ''} ${profile.last_name || ''}</p>
                    <p><strong>البريد:</strong> ${profile.email || ''}</p>
                </div>
                <div class="card"><h3>💰 أبرز الأصول</h3><div>${preview || 'لا توجد أصول معروضة'}</div></div>
            </div>
        `;
    } catch(e) { container.innerHTML = '<div class="card error">حدث خطأ في تحميل البيانات</div>'; }
}