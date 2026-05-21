function renderAuthForms() {
    const authDiv = document.getElementById('authSection');
    authDiv.innerHTML = `
        <div class="card" id="loginSection">
            <h2>🔐 تسجيل الدخول</h2>
            <input type="email" id="loginEmail" placeholder="البريد الإلكتروني">
            <input type="password" id="loginPassword" placeholder="كلمة المرور">
            <button id="loginBtn">دخول</button>
            <div id="loginError" class="error"></div>
            <hr>
            <button id="googleLoginBtn" class="btn-secondary"><i class="fab fa-google"></i> تسجيل الدخول عبر Google</button>
            <p>ليس لديك حساب؟ <a href="#" id="showRegister">إنشاء حساب جديد</a></p>
        </div>
        <div id="registerForm" style="display:none;" class="card">
            <h2>📝 تسجيل جديد (بيانات كاملة)</h2>
            <div class="flex-row">
                <div>
                    <input type="text" id="regFirstName" placeholder="الاسم الأول *">
                    <input type="text" id="regMiddleName" placeholder="اسم الأب">
                    <input type="text" id="regLastName" placeholder="اسم العائلة *">
                    <input type="text" id="regMotherName" placeholder="اسم الأم">
                </div>
                <div>
                    <input type="text" id="regNickname" placeholder="الكنية (أبو ...)">
                    <select id="regGender"><option value="M">ذكر</option><option value="F">أنثى</option></select>
                    <input type="date" id="regBirthDate" placeholder="تاريخ الميلاد">
                    <input type="text" id="regNationalId" placeholder="الرقم الوطني">
                </div>
            </div>
            <input type="email" id="regEmail" placeholder="البريد الإلكتروني *">
            <input type="password" id="regPassword" placeholder="كلمة المرور *">
            <button id="registerBtn">تسجيل</button>
            <div id="registerError" class="error"></div>
            <button id="backToLogin" class="btn-secondary">رجوع</button>
        </div>
    `;
    attachAuthEvents();
}

function attachAuthEvents() {
    document.getElementById('loginBtn').onclick = async () => {
        const email = document.getElementById('loginEmail').value;
        const password = document.getElementById('loginPassword').value;
        try {
            const data = await apiCall('/auth/login', 'POST', { email, password });
            token = data.token;
            localStorage.setItem('ncq_token', token);
            document.getElementById('authSection').style.display = 'none';
            document.getElementById('appContent').style.display = 'block';
            if (typeof loadDashboard === 'function') loadDashboard();
            showPage('dashboard');
        } catch (err) {
            document.getElementById('loginError').innerText = err.message;
        }
    };
    document.getElementById('registerBtn').onclick = async () => {
        const first_name = document.getElementById('regFirstName').value;
        const last_name = document.getElementById('regLastName').value;
        const email = document.getElementById('regEmail').value;
        const password = document.getElementById('regPassword').value;
        const gender = document.getElementById('regGender').value;
        const middle_name = document.getElementById('regMiddleName').value;
        const mother_name = document.getElementById('regMotherName').value;
        const nickname = document.getElementById('regNickname').value;
        const date_of_birth = document.getElementById('regBirthDate').value;
        const national_id = document.getElementById('regNationalId').value;
        try {
            await apiCall('/auth/register', 'POST', { first_name, middle_name, last_name, mother_name, nickname, gender, date_of_birth, email, password, national_id });
            alert('تم التسجيل بنجاح، يمكنك تسجيل الدخول الآن');
            toggleRegister(false);
        } catch (err) {
            document.getElementById('registerError').innerText = err.message;
        }
    };
    document.getElementById('showRegister').onclick = (e) => { e.preventDefault(); toggleRegister(true); };
    document.getElementById('backToLogin').onclick = () => toggleRegister(false);
    document.getElementById('googleLoginBtn').onclick = () => alert('سيتم إضافة Google OAuth لاحقاً');
}

function toggleRegister(show) {
    document.getElementById('registerForm').style.display = show ? 'block' : 'none';
    document.getElementById('loginSection').style.display = show ? 'none' : 'block';
}

function logout() {
    localStorage.removeItem('ncq_token');
    token = null;
    document.getElementById('authSection').style.display = 'block';
    document.getElementById('appContent').style.display = 'none';
    renderAuthForms();
}