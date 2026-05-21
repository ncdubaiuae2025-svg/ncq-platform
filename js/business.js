async function loadBusiness() {
    const container = document.getElementById('businessPage');
    container.innerHTML = `
        <h2>🏢 إدارة الأعمال (الشركات والفروع)</h2>
        <div class="card">
            <h3>إنشاء كيان جديد</h3>
            <input type="text" id="entityName" placeholder="الاسم">
            <select id="entityTypeCode"><option value="company">شركة</option><option value="manufacturing_site">معمل</option><option value="pharmacy">صيدلية</option><option value="branch">فرع</option></select>
            <input type="text" id="entitySectorCode" placeholder="رمز القطاع (IND, PHARMA, ...)">
            <button id="createEntityBtn">إنشاء</button>
            <div id="entityResult"></div>
        </div>
        <div class="card">
            <h3>إضافة منتج</h3>
            <input type="text" id="productName" placeholder="اسم المنتج">
            <input type="text" id="productGTIN" placeholder="GTIN (باركود)">
            <input type="text" id="productUnit" placeholder="الوحدة (علبة، كرتون)">
            <input type="number" id="productPrice" placeholder="السعر">
            <input type="number" id="manufacturerEntityId" placeholder="معرّف الكيان المصنع (entity_id)">
            <button id="createProductBtn">إضافة منتج</button>
            <div id="productResult"></div>
        </div>
        <div class="card">
            <h3>إضافة دفعة إنتاج</h3>
            <input type="number" id="batchItemId" placeholder="معرّف المنتج">
            <input type="number" id="batchManufacturerId" placeholder="معرّف المصنع">
            <input type="number" id="batchBranchId" placeholder="معرّف الفرع المنتج">
            <input type="text" id="batchNumber" placeholder="رقم الدفعة">
            <input type="date" id="batchProdDate">
            <input type="date" id="batchExpDate">
            <input type="number" id="batchQuantity" placeholder="الكمية المنتجة">
            <button id="createBatchBtn">إضافة دفعة</button>
        </div>
        <div class="card">
            <h3>بيع منتج</h3>
            <input type="number" id="sellFromEntity" placeholder="من كيان">
            <input type="number" id="sellToEntity" placeholder="إلى كيان">
            <input type="number" id="sellItemId" placeholder="معرّف المنتج">
            <input type="number" id="sellBatchId" placeholder="معرّف الدفعة">
            <input type="number" id="sellQuantity" placeholder="الكمية">
            <input type="number" id="sellUnitPrice" placeholder="سعر الوحدة">
            <button id="sellProductBtn">تنفيذ البيع</button>
        </div>
    `;
    attachBusinessEvents();
}

function attachBusinessEvents() {
    document.getElementById('createEntityBtn').onclick = async () => {
        const name = document.getElementById('entityName').value;
        const entity_type_code = document.getElementById('entityTypeCode').value;
        const sector_code = document.getElementById('entitySectorCode').value;
        try {
            const res = await apiCall('/entities', 'POST', { entity_type_code, sector_code, name });
            document.getElementById('entityResult').innerHTML = `<span class="success">تم الإنشاء: ${res.entity.code}</span>`;
        } catch(e) { alert(e.message); }
    };
    document.getElementById('createProductBtn').onclick = async () => {
        const name = document.getElementById('productName').value;
        const gtin = document.getElementById('productGTIN').value;
        const unit = document.getElementById('productUnit').value;
        const default_price = parseFloat(document.getElementById('productPrice').value);
        const manufacturer_entity_id = parseInt(document.getElementById('manufacturerEntityId').value);
        try {
            const res = await apiCall('/products', 'POST', { name, gtin, unit, default_price, manufacturer_entity_id });
            alert(`تم إضافة المنتج برقم SKU: ${res.sku}`);
        } catch(e) { alert(e.message); }
    };
    document.getElementById('createBatchBtn').onclick = async () => {
        const item_id = parseInt(document.getElementById('batchItemId').value);
        const manufacturer_entity_id = parseInt(document.getElementById('batchManufacturerId').value);
        const producing_branch_id = parseInt(document.getElementById('batchBranchId').value);
        const batch_number = document.getElementById('batchNumber').value;
        const production_date = document.getElementById('batchProdDate').value;
        const expiry_date = document.getElementById('batchExpDate').value;
        const quantity_produced = parseFloat(document.getElementById('batchQuantity').value);
        const unit = 'قطعة';
        try {
            await apiCall('/batches', 'POST', { item_id, manufacturer_entity_id, producing_branch_id, batch_number, production_date, expiry_date, quantity_produced, unit });
            alert('تم إضافة الدفعة');
        } catch(e) { alert(e.message); }
    };
    document.getElementById('sellProductBtn').onclick = async () => {
        const from_entity_id = parseInt(document.getElementById('sellFromEntity').value);
        const to_entity_id = parseInt(document.getElementById('sellToEntity').value);
        const item_id = parseInt(document.getElementById('sellItemId').value);
        const batch_id = parseInt(document.getElementById('sellBatchId').value);
        const quantity = parseFloat(document.getElementById('sellQuantity').value);
        const unit_price = parseFloat(document.getElementById('sellUnitPrice').value);
        const items = [{ item_id, batch_id, quantity, unit_price }];
        const transaction_date = new Date().toISOString().slice(0,10);
        try {
            const res = await apiCall('/sell', 'POST', { from_entity_id, to_entity_id, items, transaction_date });
            alert(`تم البيع بمبلغ ${res.total_amount}`);
        } catch(e) { alert(e.message); }
    };
}