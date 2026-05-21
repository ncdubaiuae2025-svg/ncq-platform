-- ======================================================
-- NCQ Platform - الإصدار النهائي المتكامل v8.0
-- قاعدة البيانات: clan_platform_final (أو أي اسم)
-- التاريخ: 2025-05-20
-- يشمل جميع الجداول والعلاقات والبيانات الأولية المتفق عليها
-- ======================================================

-- تفعيل الامتدادات
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS ltree;

-- ======================================================
-- 1. المستويات القبلية والمواقع الجغرافية والديانات
-- ======================================================

CREATE TABLE IF NOT EXISTS tribal_levels (
    level_id          SMALLINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    level_code        VARCHAR(10) NOT NULL UNIQUE,
    level_name        VARCHAR(50) NOT NULL,
    level_order       SMALLINT NOT NULL,
    parent_level_code VARCHAR(10) REFERENCES tribal_levels(level_code),
    max_sub_levels    SMALLINT,
    description       TEXT,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS locations (
    location_id        SERIAL PRIMARY KEY,
    public_id          UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    location_name      VARCHAR(200) NOT NULL,
    location_type      VARCHAR(50) NOT NULL,
    parent_location_id INT REFERENCES locations(location_id),
    hierarchy_path     LTREE,
    is_rural           BOOLEAN NOT NULL DEFAULT FALSE,
    postal_code        VARCHAR(20),
    coordinates        POINT,
    metadata           JSONB,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS religions (
    religion_id   SMALLINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name          VARCHAR(50) NOT NULL UNIQUE,
    has_zakat     BOOLEAN NOT NULL DEFAULT FALSE,
    service_fee_percent DECIMAL(5,2) NOT NULL DEFAULT 0,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS religious_sects (
    sect_id       SMALLINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    religion_id   SMALLINT NOT NULL REFERENCES religions(religion_id),
    name          VARCHAR(100) NOT NULL,
    description   TEXT,
    zakat_rules   JSONB,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unique_sect_name_per_religion UNIQUE (religion_id, name)
);

CREATE TABLE IF NOT EXISTS religious_committees (
    committee_id   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    religion_id    SMALLINT NOT NULL REFERENCES religions(religion_id),
    committee_name VARCHAR(200) NOT NULL,
    description    TEXT,
    parent_committee_id BIGINT REFERENCES religious_committees(committee_id),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ======================================================
-- 2. الأشخاص والكيانات الأساسية
-- ======================================================

CREATE TABLE IF NOT EXISTS persons (
    person_id               BIGSERIAL PRIMARY KEY,
    public_id               UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    national_id             VARCHAR(20) UNIQUE,
    national_id_status      VARCHAR(20) NOT NULL DEFAULT 'official' CHECK (national_id_status IN ('official', 'historical', 'placeholder')),
    first_name              VARCHAR(100) NOT NULL,
    middle_name             VARCHAR(100),
    last_name               VARCHAR(100) NOT NULL,
    full_name               TEXT GENERATED ALWAYS AS (first_name || ' ' || COALESCE(middle_name || ' ', '') || last_name) STORED,
    mother_name             VARCHAR(100),
    nickname                VARCHAR(100),
    gender                  CHAR(1) CHECK (gender IN ('M', 'F', 'U')),
    date_of_birth           DATE,
    hijri_birth_date        DATE,
    birth_place_id          INT REFERENCES locations(location_id) ON DELETE SET NULL,
    marital_status          VARCHAR(20) DEFAULT 'single' CHECK (marital_status IN ('single', 'married', 'divorced', 'widowed')),
    tribal_title            VARCHAR(100),
    is_deceased             BOOLEAN NOT NULL DEFAULT FALSE,
    death_date              DATE,
    phone                   VARCHAR(20),
    email                   VARCHAR(100),
    profile_picture_url     TEXT,
    preferred_language      VARCHAR(10) DEFAULT 'ar',
    timezone                VARCHAR(50) DEFAULT 'Asia/Riyadh',
    last_known_location_id  INT REFERENCES locations(location_id) ON DELETE SET NULL,
    blood_type              VARCHAR(5) CHECK (blood_type IN ('A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
    emergency_contact_person_id BIGINT REFERENCES persons(person_id) ON DELETE SET NULL,
    father_public_id        UUID REFERENCES persons(public_id) ON DELETE SET NULL,
    mother_public_id        UUID REFERENCES persons(public_id) ON DELETE SET NULL,
    father_match_status     VARCHAR(20) DEFAULT 'pending' CHECK (father_match_status IN ('pending', 'auto_matched', 'needs_review', 'manual', 'none')),
    mother_match_status     VARCHAR(20) DEFAULT 'pending',
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tribal_timeline (
    timeline_id    BIGSERIAL PRIMARY KEY,
    person_id      BIGINT NOT NULL REFERENCES persons(person_id) ON DELETE CASCADE,
    tribal_code    VARCHAR(200) NOT NULL,
    title          VARCHAR(100),
    valid_from     DATE NOT NULL,
    valid_until    DATE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
    user_id        BIGSERIAL PRIMARY KEY,
    person_id      BIGINT UNIQUE NOT NULL REFERENCES persons(person_id) ON DELETE CASCADE,
    email          VARCHAR(100) NOT NULL UNIQUE,
    password_hash  TEXT NOT NULL,
    role           VARCHAR(50) NOT NULL DEFAULT 'member',
    is_active      BOOLEAN NOT NULL DEFAULT TRUE,
    last_login     TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ======================================================
-- 3. المجالس والقضاء والأصول الثابتة والعقارات
-- ======================================================

CREATE TABLE IF NOT EXISTS council_types (
    council_type_id SMALLINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    type_name VARCHAR(50) NOT NULL UNIQUE,
    description TEXT
);

CREATE TABLE IF NOT EXISTS councils (
    council_id        BIGSERIAL PRIMARY KEY,
    public_id         UUID DEFAULT gen_random_uuid() UNIQUE,
    council_name      VARCHAR(100) NOT NULL,
    council_type_id   SMALLINT NOT NULL REFERENCES council_types(council_type_id),
    jurisdiction_level VARCHAR(50),
    parent_council_id BIGINT REFERENCES councils(council_id),
    entity_id         BIGINT,
    created_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS council_members (
    council_member_id BIGSERIAL PRIMARY KEY,
    council_id        BIGINT NOT NULL REFERENCES councils(council_id) ON DELETE CASCADE,
    person_id         BIGINT NOT NULL REFERENCES persons(person_id) ON DELETE CASCADE,
    role              VARCHAR(50),
    start_date        DATE NOT NULL DEFAULT CURRENT_DATE,
    end_date          DATE,
    UNIQUE(council_id, person_id, start_date)
);

CREATE TABLE IF NOT EXISTS council_meetings (
    meeting_id    BIGSERIAL PRIMARY KEY,
    council_id    BIGINT NOT NULL REFERENCES councils(council_id),
    meeting_date  TIMESTAMPTZ NOT NULL,
    decision      TEXT,
    created_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS case_types (
    case_type_id SERIAL PRIMARY KEY,
    type_name    VARCHAR(100) NOT NULL UNIQUE,
    description  TEXT
);

CREATE TABLE IF NOT EXISTS grievances (
    grievance_id  BIGSERIAL PRIMARY KEY,
    case_number   VARCHAR(50) UNIQUE,
    plaintiff_id  BIGINT NOT NULL REFERENCES persons(person_id),
    defendant_id  BIGINT NOT NULL REFERENCES persons(person_id),
    case_type_id  INT REFERENCES case_types(case_type_id),
    council_id    BIGINT REFERENCES councils(council_id),
    status        VARCHAR(50) DEFAULT 'pending',
    filed_date    TIMESTAMPTZ DEFAULT NOW(),
    resolution    TEXT
);

CREATE TABLE IF NOT EXISTS grievance_escalations (
    escalation_id    BIGSERIAL PRIMARY KEY,
    grievance_id     BIGINT NOT NULL REFERENCES grievances(grievance_id),
    from_council_id  BIGINT REFERENCES councils(council_id),
    to_council_id    BIGINT REFERENCES councils(council_id),
    escalation_date  TIMESTAMPTZ DEFAULT NOW(),
    reason           TEXT
);

CREATE TABLE IF NOT EXISTS arbitration_awards (
    award_id     BIGSERIAL PRIMARY KEY,
    grievance_id BIGINT REFERENCES grievances(grievance_id),
    council_id   BIGINT REFERENCES councils(council_id),
    award_text   TEXT,
    issued_date  DATE DEFAULT CURRENT_DATE,
    executed     BOOLEAN DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS court_fees (
    fee_id         SERIAL PRIMARY KEY,
    council_id     BIGINT REFERENCES councils(council_id),
    min_amount     DECIMAL(12,2),
    max_amount     DECIMAL(12,2),
    fee_percentage DECIMAL(5,2),
    fixed_fee      DECIMAL(12,2)
);

CREATE TABLE IF NOT EXISTS governance_settings (
    setting_id    SERIAL PRIMARY KEY,
    setting_key   VARCHAR(100) UNIQUE,
    setting_value TEXT,
    description   TEXT
);

CREATE TABLE IF NOT EXISTS asset_types (
    asset_type_id SERIAL PRIMARY KEY,
    type_name     VARCHAR(50) NOT NULL UNIQUE,
    parent_type_id INT REFERENCES asset_types(asset_type_id)
);

CREATE TABLE IF NOT EXISTS assets (
    asset_id       BIGSERIAL PRIMARY KEY,
    public_id      UUID DEFAULT gen_random_uuid() UNIQUE,
    asset_name     VARCHAR(200) NOT NULL,
    asset_type_id  INT REFERENCES asset_types(asset_type_id),
    owner_person_id BIGINT REFERENCES persons(person_id),
    owner_entity_id BIGINT,
    description    TEXT,
    value          DECIMAL(20,2),
    created_at     TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS asset_shares (
    share_id        BIGSERIAL PRIMARY KEY,
    asset_id        BIGINT NOT NULL REFERENCES assets(asset_id),
    person_id       BIGINT REFERENCES persons(person_id),
    entity_id       BIGINT,
    share_percentage DECIMAL(5,2),
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS asset_encumbrances (
    encumbrance_id   BIGSERIAL PRIMARY KEY,
    asset_id         BIGINT NOT NULL REFERENCES assets(asset_id),
    type             VARCHAR(50) NOT NULL,
    holder_person_id BIGINT REFERENCES persons(person_id),
    amount           DECIMAL(20,2),
    start_date       DATE,
    end_date         DATE
);

CREATE TABLE IF NOT EXISTS real_estate_listings (
    listing_id    BIGSERIAL PRIMARY KEY,
    asset_id      BIGINT NOT NULL REFERENCES assets(asset_id),
    listing_type  VARCHAR(20) NOT NULL,
    price         DECIMAL(20,2),
    status        VARCHAR(20) DEFAULT 'active',
    created_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS real_estate_contracts (
    contract_id     BIGSERIAL PRIMARY KEY,
    listing_id      BIGINT REFERENCES real_estate_listings(listing_id),
    buyer_person_id BIGINT REFERENCES persons(person_id),
    seller_person_id BIGINT REFERENCES persons(person_id),
    contract_date   DATE DEFAULT CURRENT_DATE,
    total_amount    DECIMAL(20,2),
    status          VARCHAR(20)
);

CREATE TABLE IF NOT EXISTS contract_payments (
    payment_id     BIGSERIAL PRIMARY KEY,
    contract_id    BIGINT REFERENCES real_estate_contracts(contract_id),
    amount         DECIMAL(20,2),
    payment_date   DATE DEFAULT CURRENT_DATE,
    payment_method VARCHAR(50)
);

CREATE TABLE IF NOT EXISTS broker_entities (
    broker_id     BIGSERIAL PRIMARY KEY,
    entity_name   VARCHAR(100),
    person_id     BIGINT REFERENCES persons(person_id),
    license_number VARCHAR(50)
);

CREATE TABLE IF NOT EXISTS broker_services (
    service_id         BIGSERIAL PRIMARY KEY,
    broker_id          BIGINT REFERENCES broker_entities(broker_id),
    listing_id         BIGINT REFERENCES real_estate_listings(listing_id),
    commission_percentage DECIMAL(5,2),
    created_at         TIMESTAMPTZ DEFAULT NOW()
);

-- ======================================================
-- 4. الصحة والتعليم والخبرات والزكاة والوصاية
-- ======================================================

CREATE TABLE IF NOT EXISTS medical_records (
    record_id    BIGSERIAL PRIMARY KEY,
    person_id    BIGINT REFERENCES persons(person_id),
    record_date  DATE DEFAULT CURRENT_DATE,
    diagnosis    TEXT,
    treatment    TEXT,
    doctor_name  VARCHAR(100)
);

CREATE TABLE IF NOT EXISTS appointments (
    appointment_id BIGSERIAL PRIMARY KEY,
    person_id      BIGINT REFERENCES persons(person_id),
    appointment_date TIMESTAMPTZ,
    reason         TEXT,
    status         VARCHAR(20)
);

CREATE TABLE IF NOT EXISTS educational_institutions (
    institution_id BIGSERIAL PRIMARY KEY,
    institution_name VARCHAR(200),
    entity_id      BIGINT,
    location       TEXT
);

CREATE TABLE IF NOT EXISTS enrollments (
    enrollment_id   BIGSERIAL PRIMARY KEY,
    person_id       BIGINT REFERENCES persons(person_id),
    institution_id  BIGINT REFERENCES educational_institutions(institution_id),
    enrollment_date DATE,
    graduation_date DATE
);

CREATE TABLE IF NOT EXISTS academic_records (
    academic_id   BIGSERIAL PRIMARY KEY,
    enrollment_id BIGINT REFERENCES enrollments(enrollment_id),
    subject       VARCHAR(100),
    grade         VARCHAR(5),
    semester      INT
);

CREATE TABLE IF NOT EXISTS work_experience (
    experience_id BIGSERIAL PRIMARY KEY,
    person_id     BIGINT REFERENCES persons(person_id),
    job_title     VARCHAR(100),
    employer      VARCHAR(100),
    start_date    DATE,
    end_date      DATE,
    description   TEXT
);

CREATE TABLE IF NOT EXISTS zakat_records (
    zakat_id     BIGSERIAL PRIMARY KEY,
    person_id    BIGINT REFERENCES persons(person_id),
    year         INT,
    zakat_base   DECIMAL(20,2),
    zakat_amount DECIMAL(20,2),
    paid         BOOLEAN DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS guardianships (
    guardianship_id BIGSERIAL PRIMARY KEY,
    guardian_person_id BIGINT REFERENCES persons(person_id),
    ward_person_id  BIGINT REFERENCES persons(person_id),
    type            VARCHAR(50),
    start_date      DATE,
    end_date        DATE
);

CREATE TABLE IF NOT EXISTS audit_logs (
    log_id         BIGSERIAL PRIMARY KEY,
    table_name     VARCHAR(50),
    record_id      BIGINT,
    action         VARCHAR(10),
    old_data       JSONB,
    new_data       JSONB,
    changed_by_person_id BIGINT REFERENCES persons(person_id),
    changed_at     TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS person_entity_relations (
    relation_id    BIGSERIAL PRIMARY KEY,
    person_id      BIGINT REFERENCES persons(person_id),
    entity_id      BIGINT,
    relation_type  VARCHAR(50),
    start_date     DATE,
    end_date       DATE
);

-- ======================================================
-- 5. الكيانات الموسعة (مرنة للمحاسبة والمخزون والشركات)
-- ======================================================

CREATE TABLE IF NOT EXISTS entity_types (
    entity_type_id SMALLINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    type_code      VARCHAR(20) NOT NULL UNIQUE,
    type_name      VARCHAR(100) NOT NULL,
    description    TEXT,
    is_builtin     BOOLEAN NOT NULL DEFAULT FALSE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS entities (
    entity_id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    public_id            UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    entity_type_id       SMALLINT NOT NULL REFERENCES entity_types(entity_type_id),
    person_id            BIGINT REFERENCES persons(person_id) ON DELETE SET NULL,
    parent_entity_id     BIGINT REFERENCES entities(entity_id) ON DELETE CASCADE,
    name                 VARCHAR(255) NOT NULL,
    legal_name           VARCHAR(255),
    tax_number           VARCHAR(50),
    registration_number  VARCHAR(100),
    sect_id              SMALLINT REFERENCES religious_sects(sect_id),
    default_country_code CHAR(3),
    manufacturer_code    VARCHAR(20),
    is_active            BOOLEAN NOT NULL DEFAULT TRUE,
    metadata             JSONB,
    entity_code          VARCHAR(50) UNIQUE,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS entity_relationships (
    relationship_id   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    relationship_type VARCHAR(50) NOT NULL,
    from_entity_id    BIGINT NOT NULL REFERENCES entities(entity_id) ON DELETE CASCADE,
    to_entity_id      BIGINT NOT NULL REFERENCES entities(entity_id) ON DELETE CASCADE,
    start_date        DATE NOT NULL,
    end_date          DATE,
    metadata          JSONB,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_dates CHECK (end_date IS NULL OR end_date >= start_date),
    CONSTRAINT unique_relationship UNIQUE (relationship_type, from_entity_id, to_entity_id, start_date)
);

CREATE TABLE IF NOT EXISTS entity_addresses (
    address_id    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    entity_id     BIGINT NOT NULL REFERENCES entities(entity_id) ON DELETE CASCADE,
    location_id   INT NOT NULL REFERENCES locations(location_id),
    address_line  TEXT,
    start_date    DATE NOT NULL,
    end_date      DATE,
    is_primary    BOOLEAN NOT NULL DEFAULT FALSE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS entity_international_codes (
    code_id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    entity_id         BIGINT NOT NULL REFERENCES entities(entity_id) ON DELETE CASCADE,
    code_type         VARCHAR(50) NOT NULL,
    code_value        VARCHAR(100) NOT NULL,
    issuing_authority VARCHAR(255),
    is_primary        BOOLEAN NOT NULL DEFAULT FALSE,
    valid_from        DATE,
    valid_until       DATE,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unique_entity_code_type UNIQUE (entity_id, code_type, code_value)
);

CREATE TABLE IF NOT EXISTS entity_licenses (
    license_id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    entity_id         BIGINT NOT NULL REFERENCES entities(entity_id) ON DELETE CASCADE,
    license_type      VARCHAR(50) NOT NULL,
    license_number    VARCHAR(100) NOT NULL,
    issuing_authority VARCHAR(255) NOT NULL,
    issue_date        DATE NOT NULL,
    expiry_date       DATE,
    document_url      TEXT,
    metadata          JSONB,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unique_entity_license UNIQUE (entity_id, license_type, license_number)
);

-- ======================================================
-- 6. النظام المحاسبي الموحد
-- ======================================================

CREATE TABLE IF NOT EXISTS chart_of_accounts (
    account_id        BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_code      VARCHAR(50) NOT NULL UNIQUE,
    account_name      VARCHAR(255) NOT NULL,
    account_type      VARCHAR(50) NOT NULL,
    parent_account_id BIGINT REFERENCES chart_of_accounts(account_id) ON DELETE SET NULL,
    level             SMALLINT NOT NULL DEFAULT 0,
    is_leaf           BOOLEAN NOT NULL DEFAULT TRUE,
    normal_side       CHAR(1) NOT NULL CHECK (normal_side IN ('D', 'C')),
    description       TEXT,
    metadata          JSONB,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fiscal_periods (
    period_id     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    entity_id     BIGINT REFERENCES entities(entity_id) ON DELETE CASCADE,
    name          VARCHAR(100) NOT NULL,
    start_date    DATE NOT NULL,
    end_date      DATE NOT NULL,
    hijri_year    SMALLINT,
    period_type   VARCHAR(20) NOT NULL CHECK (period_type IN ('monthly', 'quarterly', 'semi_annual', 'annual', 'custom')),
    status        VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'archived')),
    closed_on     TIMESTAMPTZ,
    metadata      JSONB,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unique_entity_period_name UNIQUE (entity_id, name)
);

CREATE TABLE IF NOT EXISTS account_balance (
    balance_id      BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    account_id      BIGINT NOT NULL REFERENCES chart_of_accounts(account_id) ON DELETE CASCADE,
    entity_id       BIGINT NOT NULL REFERENCES entities(entity_id) ON DELETE CASCADE,
    period_id       BIGINT NOT NULL REFERENCES fiscal_periods(period_id) ON DELETE CASCADE,
    opening_balance DECIMAL(20,2) NOT NULL DEFAULT 0,
    total_debit     DECIMAL(20,2) NOT NULL DEFAULT 0,
    total_credit    DECIMAL(20,2) NOT NULL DEFAULT 0,
    closing_balance DECIMAL(20,2) GENERATED ALWAYS AS (opening_balance + total_debit - total_credit) STORED,
    last_updated    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unique_account_period_entity UNIQUE (account_id, entity_id, period_id)
);

CREATE TABLE IF NOT EXISTS journal_entries (
    entry_id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    transaction_date  DATE NOT NULL,
    period_id         BIGINT NOT NULL REFERENCES fiscal_periods(period_id) ON DELETE RESTRICT,
    entity_id         BIGINT NOT NULL REFERENCES entities(entity_id) ON DELETE CASCADE,
    account_id        BIGINT NOT NULL REFERENCES chart_of_accounts(account_id) ON DELETE RESTRICT,
    debit             DECIMAL(20,2) NOT NULL DEFAULT 0 CHECK (debit >= 0),
    credit            DECIMAL(20,2) NOT NULL DEFAULT 0 CHECK (credit >= 0),
    reference_type    VARCHAR(50),
    reference_id      BIGINT,
    description       TEXT,
    created_by_entity BIGINT REFERENCES entities(entity_id) ON DELETE SET NULL,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT check_amount CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))
);

-- ======================================================
-- 7. المخزون والدفعات
-- ======================================================

CREATE TABLE IF NOT EXISTS inventory_items (
    item_id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sku                    VARCHAR(100) NOT NULL UNIQUE,
    gtin                   VARCHAR(14) UNIQUE,
    name                   VARCHAR(255) NOT NULL,
    category               VARCHAR(100),
    unit                   VARCHAR(20) NOT NULL,
    manufacturer_entity_id BIGINT NOT NULL REFERENCES entities(entity_id) ON DELETE RESTRICT,
    country_of_origin_code CHAR(3),
    has_expiry             BOOLEAN NOT NULL DEFAULT FALSE,
    has_batch              BOOLEAN NOT NULL DEFAULT TRUE,
    default_cost           DECIMAL(20,2),
    default_price          DECIMAL(20,2),
    requires_prescription  BOOLEAN NOT NULL DEFAULT FALSE,
    metadata               JSONB,
    created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_balances (
    inventory_balance_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    item_id              BIGINT NOT NULL REFERENCES inventory_items(item_id) ON DELETE CASCADE,
    entity_id            BIGINT NOT NULL REFERENCES entities(entity_id) ON DELETE CASCADE,
    location_id          INT REFERENCES locations(location_id),
    quantity             DECIMAL(20,2) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    reserved_quantity    DECIMAL(20,2) NOT NULL DEFAULT 0,
    average_cost         DECIMAL(20,2),
    last_updated         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unique_item_entity_location UNIQUE (item_id, entity_id, location_id)
);

CREATE TABLE IF NOT EXISTS batches (
    batch_id               BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    item_id                BIGINT NOT NULL REFERENCES inventory_items(item_id) ON DELETE RESTRICT,
    manufacturer_entity_id BIGINT NOT NULL REFERENCES entities(entity_id) ON DELETE RESTRICT,
    producing_branch_id    BIGINT NOT NULL REFERENCES entities(entity_id) ON DELETE RESTRICT,
    location_id            INT REFERENCES locations(location_id),
    batch_number           VARCHAR(100) NOT NULL,
    internal_batch_code    VARCHAR(100) NOT NULL UNIQUE,
    production_date        DATE NOT NULL,
    expiry_date            DATE,
    quantity_produced      DECIMAL(20,2) NOT NULL,
    unit                   VARCHAR(20) NOT NULL,
    license_reference      VARCHAR(100),
    metadata               JSONB,
    created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unique_manufacturer_batch UNIQUE (manufacturer_entity_id, batch_number)
);

CREATE TABLE IF NOT EXISTS transactions (
    transaction_id    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    transaction_type  VARCHAR(50) NOT NULL,
    from_entity_id    BIGINT NOT NULL REFERENCES entities(entity_id) ON DELETE RESTRICT,
    to_entity_id      BIGINT NOT NULL REFERENCES entities(entity_id) ON DELETE RESTRICT,
    transaction_date  DATE NOT NULL,
    period_id         BIGINT NOT NULL REFERENCES fiscal_periods(period_id) ON DELETE RESTRICT,
    total_amount      DECIMAL(20,2) NOT NULL,
    currency          CHAR(3) NOT NULL DEFAULT 'SAR',
    reference         VARCHAR(100),
    description       TEXT,
    status            VARCHAR(20) NOT NULL DEFAULT 'draft',
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    posted_at         TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS transaction_lines (
    line_id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    transaction_id  BIGINT NOT NULL REFERENCES transactions(transaction_id) ON DELETE CASCADE,
    item_id         BIGINT REFERENCES inventory_items(item_id) ON DELETE SET NULL,
    batch_id        BIGINT REFERENCES batches(batch_id) ON DELETE SET NULL,
    description     TEXT,
    quantity        DECIMAL(20,2) NOT NULL DEFAULT 1,
    unit_price      DECIMAL(20,2) NOT NULL,
    discount        DECIMAL(20,2) NOT NULL DEFAULT 0,
    line_total      DECIMAL(20,2) GENERATED ALWAYS AS ((quantity * unit_price) - discount) STORED,
    batch_number    VARCHAR(100),
    expiry_date     DATE,
    metadata        JSONB
);

-- ======================================================
-- 8. العملات والأصول والمحفظة متعددة الأصول والأسعار
-- ======================================================

CREATE TABLE IF NOT EXISTS asset_categories (
    category_id   SMALLINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    category_name VARCHAR(50) NOT NULL UNIQUE,
    description   TEXT
);

CREATE TABLE IF NOT EXISTS assets_base (
    asset_code       VARCHAR(20) PRIMARY KEY,
    asset_name       VARCHAR(100) NOT NULL,
    category_id      SMALLINT NOT NULL REFERENCES asset_categories(category_id),
    issuer_entity_id BIGINT REFERENCES entities(entity_id) NULL,
    is_tradable      BOOLEAN NOT NULL DEFAULT TRUE,
    is_basic_share   BOOLEAN NOT NULL DEFAULT FALSE,
    metadata         JSONB,
    created_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS currencies (
    currency_code   CHAR(3) PRIMARY KEY,
    currency_name   VARCHAR(100) NOT NULL,
    symbol          VARCHAR(10),
    decimal_places  SMALLINT NOT NULL DEFAULT 2,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    source_type     VARCHAR(20) NOT NULL CHECK (source_type IN ('api', 'manual')),
    api_url         TEXT,
    added_by        BIGINT REFERENCES persons(person_id),
    created_at      TIMESTAMPTZ DEFAULT NOW(),
    updated_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS exchange_rates (
    id              BIGSERIAL PRIMARY KEY,
    from_currency   CHAR(3) NOT NULL REFERENCES currencies(currency_code),
    to_currency     CHAR(3) NOT NULL REFERENCES currencies(currency_code),
    rate            DECIMAL(20,6) NOT NULL,
    effective_date  DATE NOT NULL DEFAULT CURRENT_DATE,
    updated_at      TIMESTAMPTZ DEFAULT NOW(),
    source          VARCHAR(20) DEFAULT 'api',
    updated_by      BIGINT REFERENCES persons(person_id),
    UNIQUE(from_currency, to_currency, effective_date)
);

CREATE TABLE IF NOT EXISTS asset_prices (
    price_id        BIGSERIAL PRIMARY KEY,
    asset_code      VARCHAR(20) NOT NULL REFERENCES assets_base(asset_code),
    currency        CHAR(3) NOT NULL REFERENCES currencies(currency_code),
    price           DECIMAL(20,6) NOT NULL,
    effective_date  DATE NOT NULL DEFAULT CURRENT_DATE,
    updated_at      TIMESTAMPTZ DEFAULT NOW(),
    source          VARCHAR(20) DEFAULT 'manual',
    updated_by      BIGINT REFERENCES persons(person_id),
    UNIQUE(asset_code, currency, effective_date)
);

CREATE TABLE IF NOT EXISTS wallet_assets (
    wallet_id   BIGSERIAL PRIMARY KEY,
    person_id   BIGINT NOT NULL REFERENCES persons(person_id) ON DELETE CASCADE,
    asset_code  VARCHAR(20) NOT NULL REFERENCES assets_base(asset_code),
    balance     DECIMAL(20,2) NOT NULL DEFAULT 0,
    UNIQUE(person_id, asset_code)
);

CREATE TABLE IF NOT EXISTS stock_issuance (
    issuance_id       BIGSERIAL PRIMARY KEY,
    company_entity_id BIGINT NOT NULL REFERENCES entities(entity_id),
    asset_code        VARCHAR(20) NOT NULL REFERENCES assets_base(asset_code),
    total_shares      BIGINT NOT NULL,
    available_shares  BIGINT NOT NULL,
    price_per_share   DECIMAL(20,2),
    currency          CHAR(3) NOT NULL,
    issued_date       DATE DEFAULT CURRENT_DATE,
    status            VARCHAR(20) DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS user_displayed_assets (
    user_id       BIGINT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    asset_code    VARCHAR(20) NOT NULL REFERENCES assets_base(asset_code),
    display_order SMALLINT DEFAULT 0,
    created_at    TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (user_id, asset_code)
);

CREATE TABLE IF NOT EXISTS app_settings (
    setting_key     VARCHAR(100) PRIMARY KEY,
    setting_value   TEXT,
    description     TEXT,
    updated_by      BIGINT REFERENCES persons(person_id),
    updated_at      TIMESTAMPTZ DEFAULT NOW(),
    is_encrypted    BOOLEAN DEFAULT FALSE
);

-- ======================================================
-- 9. علاقات الأبوة (النسب)
-- ======================================================

CREATE TABLE IF NOT EXISTS person_parentage (
    parentage_id     BIGSERIAL PRIMARY KEY,
    child_person_id  BIGINT NOT NULL REFERENCES persons(person_id) ON DELETE CASCADE,
    parent_person_id BIGINT NOT NULL REFERENCES persons(person_id) ON DELETE CASCADE,
    parent_type      CHAR(1) NOT NULL CHECK (parent_type IN ('F', 'M')),
    start_date       DATE NOT NULL DEFAULT CURRENT_DATE,
    end_date         DATE,
    created_at       TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT unique_child_parent UNIQUE (child_person_id, parent_person_id, parent_type),
    CONSTRAINT valid_dates CHECK (end_date IS NULL OR end_date >= start_date)
);

-- ======================================================
-- 10. الفهارس الرئيسية
-- ======================================================

CREATE INDEX IF NOT EXISTS idx_persons_public_id ON persons(public_id);
CREATE INDEX IF NOT EXISTS idx_persons_national_id ON persons(national_id);
CREATE INDEX IF NOT EXISTS idx_persons_father_public_id ON persons(father_public_id);
CREATE INDEX IF NOT EXISTS idx_persons_mother_public_id ON persons(mother_public_id);
CREATE INDEX IF NOT EXISTS idx_tribal_timeline_person ON tribal_timeline(person_id);
CREATE INDEX IF NOT EXISTS idx_tribal_timeline_code ON tribal_timeline(tribal_code);
CREATE INDEX IF NOT EXISTS idx_councils_parent ON councils(parent_council_id);
CREATE INDEX IF NOT EXISTS idx_grievances_plaintiff ON grievances(plaintiff_id);
CREATE INDEX IF NOT EXISTS idx_grievances_defendant ON grievances(defendant_id);
CREATE INDEX IF NOT EXISTS idx_assets_owner ON assets(owner_person_id);
CREATE INDEX IF NOT EXISTS idx_entities_public_id ON entities(public_id);
CREATE INDEX IF NOT EXISTS idx_entities_person_id ON entities(person_id);
CREATE INDEX IF NOT EXISTS idx_entity_relationships_from ON entity_relationships(from_entity_id);
CREATE INDEX IF NOT EXISTS idx_entity_relationships_to ON entity_relationships(to_entity_id);
CREATE INDEX IF NOT EXISTS idx_account_balance_entity_period ON account_balance(entity_id, period_id);
CREATE INDEX IF NOT EXISTS idx_journal_entries_period ON journal_entries(period_id);
CREATE INDEX IF NOT EXISTS idx_inventory_balances_entity ON inventory_balances(entity_id);
CREATE INDEX IF NOT EXISTS idx_batches_item ON batches(item_id);
CREATE INDEX IF NOT EXISTS idx_batches_producing_branch ON batches(producing_branch_id);
CREATE INDEX IF NOT EXISTS idx_transactions_period ON transactions(period_id);
CREATE INDEX IF NOT EXISTS idx_locations_path ON locations USING GIST (hierarchy_path);
CREATE INDEX IF NOT EXISTS idx_wallet_assets_person ON wallet_assets(person_id);
CREATE INDEX IF NOT EXISTS idx_exchange_rates_pair ON exchange_rates(from_currency, to_currency, effective_date);
CREATE INDEX IF NOT EXISTS idx_asset_prices_asset ON asset_prices(asset_code, effective_date);
CREATE INDEX IF NOT EXISTS idx_user_displayed_assets_user ON user_displayed_assets(user_id);

-- ======================================================
-- 11. البيانات الأولية الأساسية
-- ======================================================

-- المستويات القبلية
INSERT INTO tribal_levels (level_code, level_name, level_order, parent_level_code, max_sub_levels) VALUES
('I', 'الفرد', 1, NULL, 0),
('F', 'الأسرة', 2, 'I', 0),
('H', 'البيت', 3, 'F', 0),
('C1', 'فصيل 1', 4, 'H', 5),
('C2', 'فصيل 2', 5, 'C1', 5),
('C3', 'فصيل 3', 6, 'C2', 5),
('C4', 'فصيل 4', 7, 'C3', 5),
('C5', 'فصيل 5', 8, 'C4', 5),
('B1', 'بطن 1', 9, 'C5', 5),
('B2', 'بطن 2', 10, 'B1', 5),
('B3', 'بطن 3', 11, 'B2', 5),
('B4', 'بطن 4', 12, 'B3', 5),
('B5', 'بطن 5', 13, 'B4', 5),
('T1', 'عشيرة 1', 14, 'B5', 5),
('T2', 'عشيرة 2', 15, 'T1', 5),
('T3', 'عشيرة 3', 16, 'T2', 5),
('T4', 'عشيرة 4', 17, 'T3', 5),
('T5', 'عشيرة 5', 18, 'T4', 5),
('Q', 'قبيلة', 19, 'T5', 1),
('P1', 'شعب 1', 20, 'Q', NULL),
('P2', 'شعب 2', 21, 'P1', NULL),
('P3', 'شعب 3', 22, 'P2', NULL),
('P4', 'شعب 4', 23, 'P3', NULL),
('P5', 'شعب 5', 24, 'P4', NULL);

-- الديانات والمذاهب
INSERT INTO religions (name, has_zakat, service_fee_percent) VALUES
('الإسلام', TRUE, 0),
('المسيحية', FALSE, 2.5),
('اليهودية', FALSE, 2.5),
('اللادينية', FALSE, 2.5)
ON CONFLICT (name) DO NOTHING;

WITH islam_id AS (SELECT religion_id FROM religions WHERE name = 'الإسلام')
INSERT INTO religious_sects (religion_id, name, description)
SELECT religion_id, 'حنفي', 'المذهب الحنفي' FROM islam_id UNION ALL
SELECT religion_id, 'مالكي', 'المذهب المالكي' FROM islam_id UNION ALL
SELECT religion_id, 'شافعي', 'المذهب الشافعي' FROM islam_id UNION ALL
SELECT religion_id, 'حنبل', 'المذهب الحنبلي' FROM islam_id UNION ALL
SELECT religion_id, 'جعفري (إثنا عشري)', 'المذهب الشيعي الجعفري' FROM islam_id UNION ALL
SELECT religion_id, 'إباضي', 'المذهب الإباضي' FROM islam_id
ON CONFLICT (religion_id, name) DO NOTHING;

WITH christianity_id AS (SELECT religion_id FROM religions WHERE name = 'المسيحية')
INSERT INTO religious_sects (religion_id, name, description)
SELECT religion_id, 'كاثوليكي', 'الكنيسة الكاثوليكية' FROM christianity_id UNION ALL
SELECT religion_id, 'أرثوذكسي', 'الكنيسة الأرثوذكسية الشرقية' FROM christianity_id UNION ALL
SELECT religion_id, 'بروتستانتي', 'الكنائس البروتستانتية' FROM christianity_id
ON CONFLICT (religion_id, name) DO NOTHING;

-- أنواع المجالس
INSERT INTO council_types (type_name, description) VALUES
('قضائي', 'مجالس الفصل في المنازعات'),
('تحكيم', 'مجالس الوساطة والتحكيم'),
('إداري', 'مجالس إدارية قبلية'),
('تشريعي', 'مجالس وضع القوانين العرفية')
ON CONFLICT (type_name) DO NOTHING;

-- المجالس الأساسية (بدون entity_id حالياً)
INSERT INTO councils (council_name, council_type_id, jurisdiction_level) VALUES
('مجلس العائلة', (SELECT council_type_id FROM council_types WHERE type_name='قضائي'), 'عائلة'),
('مجلس الفصيل الخامس', (SELECT council_type_id FROM council_types WHERE type_name='قضائي'), 'فصيل'),
('مجلس الفخذ الخامس', (SELECT council_type_id FROM council_types WHERE type_name='قضائي'), 'فخذ'),
('مجلس البطن الخامس', (SELECT council_type_id FROM council_types WHERE type_name='قضائي'), 'بطن'),
('مجلس العشيرة الخامس', (SELECT council_type_id FROM council_types WHERE type_name='قضائي'), 'عشيرة'),
('مجلس القبيلة', (SELECT council_type_id FROM council_types WHERE type_name='قضائي'), 'قبيلة'),
('مجلس الشعب', (SELECT council_type_id FROM council_types WHERE type_name='قضائي'), 'شعب'),
('مجلس التحكيم', (SELECT council_type_id FROM council_types WHERE type_name='تحكيم'), NULL),
('مجلس الأمناء', (SELECT council_type_id FROM council_types WHERE type_name='إداري'), NULL)
ON CONFLICT DO NOTHING;

-- أنواع القضايا
INSERT INTO case_types (type_name, description) VALUES
('مالي', 'نزاعات مالية'),
('جنائي', 'جرائم وعقوبات'),
('أحوال شخصية', 'زواج، طلاق، نسب'),
('أراضي', 'نزاعات على الأراضي والعقارات'),
('شرف', 'قضايا الشرف والسمعة')
ON CONFLICT (type_name) DO NOTHING;

-- أنواع الأصول (العقارات وغيرها)
INSERT INTO asset_types (type_name) VALUES
('عقار'), ('سيارة'), ('سهم'), ('ذهب'), ('نقد')
ON CONFLICT (type_name) DO NOTHING;

-- إعدادات الحوكمة
INSERT INTO governance_settings (setting_key, setting_value) VALUES
('litigation_grace_days', '7'),
('veto_percentage', '75'),
('default_court_fee_rate', '0')
ON CONFLICT (setting_key) DO NOTHING;

-- أنواع الكيانات
INSERT INTO entity_types (type_code, type_name, is_builtin) VALUES
('person', 'شخص طبيعي', TRUE),
('company', 'شركة', TRUE),
('branch', 'فرع', TRUE),
('manufacturing_site', 'موقع تصنيع (معمل)', TRUE),
('pharmacy', 'صيدلية', TRUE),
('distribution_center', 'مركز توزيع', TRUE),
('vehicle', 'مركبة', TRUE),
('driver', 'سائق', TRUE),
('council', 'مجلس', TRUE),
('clan', 'كيان قبلي', TRUE)
ON CONFLICT (type_code) DO NOTHING;

-- شجرة الحسابات الأولية
INSERT INTO chart_of_accounts (account_code, account_name, account_type, normal_side, level, is_leaf) VALUES
('1', 'أصول', 'asset', 'D', 0, FALSE),
('1-001', 'أصول متداولة', 'asset', 'D', 1, FALSE),
('1-001-001', 'نقد وخزائن', 'asset', 'D', 2, TRUE),
('1-001-002', 'أرصدة بنكية', 'asset', 'D', 2, TRUE),
('1-002', 'أصول ثابتة', 'asset', 'D', 1, FALSE),
('1-002-001', 'عقارات', 'asset', 'D', 2, TRUE),
('1-003', 'مخزون', 'asset', 'D', 1, FALSE),
('1-003-001', 'مواد خام', 'asset', 'D', 2, TRUE),
('1-003-002', 'منتجات تامة', 'asset', 'D', 2, TRUE),
('2', 'خصوم', 'liability', 'C', 0, FALSE),
('2-001', 'ذمم دائنة', 'liability', 'C', 1, TRUE),
('3', 'حقوق ملكية', 'equity', 'C', 0, FALSE),
('4', 'إيرادات', 'revenue', 'C', 0, FALSE),
('4-001', 'إيرادات مبيعات', 'revenue', 'C', 1, TRUE),
('5', 'مصروفات', 'expense', 'D', 0, FALSE),
('5-001', 'مصروفات تشغيلية', 'expense', 'D', 1, TRUE),
('6', 'حسابات زكوية', 'zakat', 'D', 0, FALSE)
ON CONFLICT (account_code) DO NOTHING;

-- دورة مالية افتراضية
INSERT INTO fiscal_periods (entity_id, name, start_date, end_date, period_type, status) VALUES
(NULL, 'السنة المالية 2025', '2025-01-01', '2025-12-31', 'annual', 'open')
ON CONFLICT (entity_id, name) DO NOTHING;

-- تصنيفات الأصول
INSERT INTO asset_categories (category_name, description) VALUES
('currency', 'العملات الورقية والرقمية'),
('metal', 'المعادن النفيسة (ذهب، فضة)'),
('stock', 'أسهم الشركات'),
('bond', 'سندات وأذونات')
ON CONFLICT (category_name) DO NOTHING;

-- العملات الأساسية (currencies)
INSERT INTO currencies (currency_code, currency_name, symbol, decimal_places, source_type, api_url) VALUES
('NCQ', 'عملة المنصة', 'NCQ', 2, 'manual', NULL),
('USD', 'دولار أمريكي', '$', 2, 'api', 'https://api.frankfurter.app/latest?from=USD'),
('EUR', 'يورو', '€', 2, 'api', 'https://api.frankfurter.app/latest?from=EUR'),
('AED', 'درهم إماراتي', 'د.إ', 2, 'api', 'https://api.frankfurter.app/latest?from=AED'),
('SYP', 'ليرة سورية', 'ل.س', 2, 'manual', NULL),
('EGP', 'جنيه مصري', 'ج.م', 2, 'manual', NULL),
('SDG', 'جنيه سوداني', 'ج.س', 2, 'manual', NULL),
('MAD', 'درهم مغربي', 'د.م.', 2, 'manual', NULL),
('TRY', 'ليرة تركية', '₺', 2, 'api', NULL),
('YER', 'ريال يمني', 'ر.ي', 2, 'manual', NULL)
ON CONFLICT (currency_code) DO NOTHING;

-- إدراج العملات في assets_base أيضاً (لتكون ضمن المحفظة متعددة الأصول)
INSERT INTO assets_base (asset_code, asset_name, category_id)
SELECT currency_code, currency_name, (SELECT category_id FROM asset_categories WHERE category_name='currency')
FROM currencies
ON CONFLICT (asset_code) DO NOTHING;

-- المعادن النفيسة
INSERT INTO assets_base (asset_code, asset_name, category_id, is_tradable) VALUES
('XAU', 'ذهب (أونصة)', (SELECT category_id FROM asset_categories WHERE category_name='metal'), TRUE),
('XAG', 'فضة (أونصة)', (SELECT category_id FROM asset_categories WHERE category_name='metal'), TRUE)
ON CONFLICT (asset_code) DO NOTHING;

-- أسعار أولية للذهب والفضة
INSERT INTO asset_prices (asset_code, currency, price, source) VALUES
('XAU', 'USD', 1950.50, 'manual'),
('XAG', 'USD', 23.20, 'manual')
ON CONFLICT (asset_code, currency, effective_date) DO NOTHING;

-- إعدادات التطبيق
INSERT INTO app_settings (setting_key, setting_value, description) VALUES
('litigation_grace_days', '7', 'عدد أيام المهلة للتقاضي'),
('veto_percentage', '75', 'النسبة المئوية للنقض'),
('default_court_fee_rate', '0', 'نسبة رسوم المحكمة الافتراضية'),
('smtp_host', 'smtp.example.com', 'خادم البريد الصادر'),
('smtp_port', '587', 'منفذ SMTP'),
('exchange_api_frankfurter', 'https://api.frankfurter.app/latest', 'مصدر أسعار العملات العالمية'),
('default_currency', 'USD', 'العملة الافتراضية للعرض'),
('admin_email', 'admin@ncq.com', 'بريد المسؤول الرئيسي')
ON CONFLICT (setting_key) DO NOTHING;

-- ======================================================
-- 12. الدوال والمشغلات الأساسية
-- ======================================================

CREATE OR REPLACE FUNCTION generate_tribal_code(p_person_id BIGINT)
RETURNS TEXT AS $$
DECLARE
    v_level_code VARCHAR(10);
    v_sequence INT;
    v_new_code TEXT;
BEGIN
    SELECT tl.level_code INTO v_level_code
    FROM tribal_timeline tt
    JOIN tribal_levels tl ON tt.title = tl.level_name
    WHERE tt.person_id = p_person_id AND tt.valid_until IS NULL
    LIMIT 1;
    IF v_level_code IS NULL THEN v_level_code := 'I'; END IF;
    SELECT COALESCE(MAX(CAST(split_part(tribal_code, '.', 3) AS INT)), 0) + 1 INTO v_sequence
    FROM tribal_timeline WHERE tribal_code LIKE 'NCQ.' || v_level_code || '.%';
    v_new_code := 'NCQ.' || v_level_code || '.' || LPAD(v_sequence::TEXT, 3, '0');
    RETURN v_new_code;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION trigger_insert_tribal_timeline()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO tribal_timeline (person_id, tribal_code, title, valid_from)
    VALUES (NEW.person_id, generate_tribal_code(NEW.person_id), 'الفرد', CURRENT_DATE);
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_persons_timeline ON persons;
CREATE TRIGGER trg_persons_timeline
AFTER INSERT ON persons
FOR EACH ROW
EXECUTE FUNCTION trigger_insert_tribal_timeline();

CREATE OR REPLACE FUNCTION update_persons_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_persons_updated_at ON persons;
CREATE TRIGGER trg_persons_updated_at
BEFORE UPDATE ON persons
FOR EACH ROW
EXECUTE FUNCTION update_persons_updated_at();

-- توليد entity_code (يمكن استخدام دالة أعمق، لكننا سنكتفي بمساعد في الخادم)
-- دالة SKU والـ internal_batch_code موجودة ولكن أضفناها سابقاً، نضعها اختصاراً:
CREATE OR REPLACE FUNCTION generate_item_sku(p_manufacturer_entity_id BIGINT, p_gtin VARCHAR(14) DEFAULT NULL)
RETURNS VARCHAR(100) AS $$
DECLARE
    v_manufacturer_code VARCHAR(20);
    v_sequence INT;
    v_sku VARCHAR(100);
BEGIN
    SELECT manufacturer_code INTO v_manufacturer_code FROM entities WHERE entity_id = p_manufacturer_entity_id;
    IF v_manufacturer_code IS NULL THEN v_manufacturer_code := 'UNKNOWN'; END IF;
    IF p_gtin IS NOT NULL THEN v_sku := 'NCQ.' || p_gtin;
    ELSE
        SELECT COALESCE(MAX(CAST(split_part(sku, '.', 3) AS INT)), 0) + 1 INTO v_sequence
        FROM inventory_items WHERE sku LIKE 'NCQ.' || v_manufacturer_code || '.%';
        v_sku := 'NCQ.' || v_manufacturer_code || '.' || LPAD(v_sequence::TEXT, 5, '0');
    END IF;
    RETURN v_sku;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION generate_internal_batch_code(
    p_item_sku VARCHAR(100),
    p_producing_branch_id BIGINT,
    p_production_date DATE,
    p_sequence INT DEFAULT NULL
) RETURNS VARCHAR(100) AS $$
DECLARE
    v_branch_code VARCHAR(20);
    v_date_str VARCHAR(8);
    v_seq INT;
BEGIN
    SELECT COALESCE(manufacturer_code, 'BR' || entity_id::TEXT) INTO v_branch_code
    FROM entities WHERE entity_id = p_producing_branch_id;
    v_date_str := TO_CHAR(p_production_date, 'YYYYMMDD');
    IF p_sequence IS NULL THEN
        SELECT COALESCE(MAX(CAST(split_part(internal_batch_code, '.', 5) AS INT)), 0) + 1 INTO v_seq
        FROM batches WHERE internal_batch_code LIKE p_item_sku || '.' || v_branch_code || '.' || v_date_str || '.%';
    ELSE
        v_seq := p_sequence;
    END IF;
    RETURN p_item_sku || '.' || v_branch_code || '.' || v_date_str || '.' || LPAD(v_seq::TEXT, 3, '0');
END;
$$ LANGUAGE plpgsql;

-- ======================================================
-- 13. رسالة النجاح النهائية
-- ======================================================
DO $$
BEGIN
    RAISE NOTICE '✅ تم إنشاء قاعدة البيانات المتكاملة NCQ v8.0 بنجاح. جميع الجداول والعلاقات والبيانات الأولية جاهزة.';
END $$;