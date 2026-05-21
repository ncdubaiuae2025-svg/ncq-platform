const API_BASE = 'http://127.0.0.1:3000/api';
let token = localStorage.getItem('ncq_token');

async function apiCall(endpoint, method = 'GET', body = null) {
    const headers = { 'Content-Type': 'application/json' };
    if (token && !endpoint.includes('/auth/login') && !endpoint.includes('/auth/register')) {
        headers['Authorization'] = `Bearer ${token}`;
    }
    const options = { method, headers };
    if (body) options.body = JSON.stringify(body);
    const response = await fetch(`${API_BASE}${endpoint}`, options);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Request failed');
    return data;
}

function showPage(pageId) {
    const pages = ['dashboard', 'profile', 'wallet', 'accounting', 'assets', 'business'];
    pages.forEach(p => {
        const el = document.getElementById(`${p}Page`);
        if (el) el.style.display = p === pageId ? 'block' : 'none';
    });
    document.querySelectorAll('.sidebar li').forEach(li => li.classList.remove('active'));
    document.querySelector(`.sidebar li[data-page="${pageId}"]`)?.classList.add('active');
    if (pageId === 'dashboard' && typeof loadDashboard === 'function') loadDashboard();
    if (pageId === 'wallet' && typeof loadWallet === 'function') loadWallet();
    if (pageId === 'profile' && typeof loadProfileForm === 'function') loadProfileForm();
    if (pageId === 'accounting' && typeof loadAccounting === 'function') loadAccounting();
    if (pageId === 'assets' && typeof loadAssets === 'function') loadAssets();
    if (pageId === 'business' && typeof loadBusiness === 'function') loadBusiness();
}