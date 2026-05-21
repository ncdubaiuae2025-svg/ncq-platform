async function loadProfileForm() {
    try {
        const profile = await apiCall('/profile');
        document.getElementById('profilePage').innerHTML = `
            <h2>✏️ تعديل الملف الشخصي</h2>
            <div class="card">
                <div class="flex-row">
                    <div>
                        <input type="text" id="profileFirstName" placeholder="الاسم الأول" value="${profile.first_name || ''}">
                        <input type="text" id="profileMiddleName" placeholder="اسم الأب" value="${profile.middle_name || ''}">
                        <input type="text" id="profileLastName" placeholder="اسم العائلة" value="${profile.last_name || ''}">
                    </div>
                    <div>
                        <input type="text" id="profileMotherName" placeholder="اسم الأم" value="${profile.mother_name || ''}">
                        <input type="text" id="profileNickname" placeholder="الكنية" value="${profile.nickname || ''}">
                        <select id="profileGender"><option value="M" ${profile.gender==='M'?'selected':''}>ذكر</option><option value="F" ${profile.gender==='F'?'selected':''}>أنثى</option></select>
                    </div>
                </div>
                <input type="date" id="profileBirthDate" placeholder="تاريخ الميلاد" value="${profile.date_of_birth || ''}">
                <input type="text" id="profilePhone" placeholder="الهاتف" value="${profile.phone || ''}">
                <button id="updateProfileBtn">تحديث البيانات</button>
                <div id="profileMsg" class="success"></div>
            </div>
        `;
        document.getElementById('updateProfileBtn').onclick = updateProfile;
    } catch(e) { document.getElementById('profilePage').innerHTML = '<div class="card error">فشل تحميل البيانات</div>'; }
}

async function updateProfile() {
    const body = {
        first_name: document.getElementById('profileFirstName').value,
        middle_name: document.getElementById('profileMiddleName').value,
        last_name: document.getElementById('profileLastName').value,
        mother_name: document.getElementById('profileMotherName').value,
        nickname: document.getElementById('profileNickname').value,
        gender: document.getElementById('profileGender').value,
        date_of_birth: document.getElementById('profileBirthDate').value,
        phone: document.getElementById('profilePhone').value
    };
    try {
        await apiCall('/profile', 'PUT', body);
        document.getElementById('profileMsg').innerText = 'تم التحديث بنجاح';
        setTimeout(() => document.getElementById('profileMsg').innerText = '', 3000);
    } catch(e) { alert(e.message); }
}