-- ============================================================================
-- COMMERCIAL BUILDING RENTAL PLATFORM - DATABASE SCHEMA
-- ============================================================================
-- Purpose: Multi-tenant commercial real estate management with automated billing
-- Database: PostgreSQL (Supabase)
-- Author: Lead Full Stack Engineer
-- ============================================================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- ENUMS
-- ============================================================================

CREATE TYPE user_role AS ENUM ('admin', 'property_manager', 'tenant');
CREATE TYPE lease_type AS ENUM ('nnn', 'gross', 'modified_gross');
CREATE TYPE invoice_status AS ENUM ('draft', 'open', 'past_due', 'paid', 'cancelled');
CREATE TYPE transaction_type AS ENUM ('payment', 'refund', 'adjustment', 'writeoff');
CREATE TYPE escalation_type AS ENUM ('fixed_amount', 'percentage', 'cpi_index');

-- ============================================================================
-- CORE TABLES
-- ============================================================================

-- User Profiles (extends Supabase Auth)
CREATE TABLE profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    role user_role NOT NULL DEFAULT 'tenant',
    phone TEXT,
    company_name TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Buildings
CREATE TABLE buildings (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name TEXT NOT NULL,
    address TEXT NOT NULL,
    city TEXT NOT NULL,
    state TEXT NOT NULL,
    zip_code TEXT NOT NULL,
    total_square_footage NUMERIC(12, 2) NOT NULL CHECK (total_square_footage > 0),
    property_manager_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
    
    -- CAM (Common Area Maintenance) tracking
    monthly_cam_total NUMERIC(15, 2) NOT NULL DEFAULT 0.00,
    
    -- Metadata
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    
    CONSTRAINT valid_square_footage CHECK (total_square_footage > 0)
);

-- Units (Spaces within buildings)
CREATE TABLE units (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    building_id UUID NOT NULL REFERENCES buildings(id) ON DELETE CASCADE,
    unit_number TEXT NOT NULL,
    floor INTEGER,
    square_footage NUMERIC(12, 2) NOT NULL CHECK (square_footage > 0),
    is_available BOOLEAN NOT NULL DEFAULT TRUE,
    
    -- Metadata
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    
    UNIQUE(building_id, unit_number)
);

-- Leases
CREATE TABLE leases (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    unit_id UUID NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
    tenant_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
    
    -- Lease terms
    lease_type lease_type NOT NULL DEFAULT 'nnn',
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    
    -- Financial terms (all monetary values use NUMERIC for precision)
    base_rent NUMERIC(15, 2) NOT NULL CHECK (base_rent >= 0),
    security_deposit NUMERIC(15, 2) NOT NULL DEFAULT 0.00,
    
    -- CAM (Common Area Maintenance) - for NNN leases
    cam_percentage NUMERIC(5, 4) CHECK (cam_percentage >= 0 AND cam_percentage <= 1),
    
    -- Escalation clause
    has_escalation BOOLEAN NOT NULL DEFAULT FALSE,
    escalation_type escalation_type,
    escalation_value NUMERIC(10, 4), -- Can be dollar amount or percentage
    escalation_frequency_months INTEGER, -- e.g., 12 for annual
    next_escalation_date DATE,
    
    -- Status
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    
    -- Metadata
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    
    CONSTRAINT valid_lease_dates CHECK (end_date > start_date),
    CONSTRAINT valid_cam_for_nnn CHECK (
        (lease_type = 'nnn' AND cam_percentage IS NOT NULL) OR
        (lease_type != 'nnn' AND cam_percentage IS NULL)
    )
);

-- Invoices
CREATE TABLE invoices (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    lease_id UUID NOT NULL REFERENCES leases(id) ON DELETE RESTRICT,
    tenant_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
    
    -- Invoice details
    invoice_number TEXT NOT NULL UNIQUE,
    billing_period_start DATE NOT NULL,
    billing_period_end DATE NOT NULL,
    due_date DATE NOT NULL,
    
    -- Financial breakdown
    base_rent_amount NUMERIC(15, 2) NOT NULL DEFAULT 0.00,
    cam_amount NUMERIC(15, 2) NOT NULL DEFAULT 0.00,
    other_charges NUMERIC(15, 2) NOT NULL DEFAULT 0.00,
    total_amount NUMERIC(15, 2) NOT NULL CHECK (total_amount >= 0),
    amount_paid NUMERIC(15, 2) NOT NULL DEFAULT 0.00 CHECK (amount_paid >= 0),
    
    -- Status
    status invoice_status NOT NULL DEFAULT 'draft',
    
    -- Metadata
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    
    CONSTRAINT valid_billing_period CHECK (billing_period_end >= billing_period_start),
    CONSTRAINT valid_payment_amount CHECK (amount_paid <= total_amount)
);

-- Transactions (Immutable Ledger)
CREATE TABLE transactions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
    tenant_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
    
    -- Transaction details
    transaction_type transaction_type NOT NULL,
    amount NUMERIC(15, 2) NOT NULL CHECK (amount != 0),
    
    -- Payment processor details
    external_transaction_id TEXT, -- Stripe/Plaid transaction ID
    payment_method TEXT, -- 'ach', 'credit_card', 'check', 'wire'
    
    -- Metadata (immutable once created)
    notes TEXT,
    processed_by UUID REFERENCES profiles(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Audit Log (for compliance and tracking manual overrides)
CREATE TABLE audit_log (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    table_name TEXT NOT NULL,
    record_id UUID NOT NULL,
    action TEXT NOT NULL, -- 'INSERT', 'UPDATE', 'DELETE'
    old_values JSONB,
    new_values JSONB,
    changed_by UUID REFERENCES profiles(id),
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reason TEXT
);

-- Lease Documents (PDFs, contracts, etc.)
CREATE TABLE lease_documents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    lease_id UUID NOT NULL REFERENCES leases(id) ON DELETE CASCADE,
    document_type TEXT NOT NULL, -- 'lease_agreement', 'amendment', 'notice', etc.
    file_name TEXT NOT NULL,
    storage_path TEXT NOT NULL, -- Supabase Storage path
    file_size_bytes INTEGER,
    uploaded_by UUID REFERENCES profiles(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- INDEXES FOR PERFORMANCE
-- ============================================================================

-- Profiles
CREATE INDEX idx_profiles_role ON profiles(role);
CREATE INDEX idx_profiles_email ON profiles(email);

-- Buildings
CREATE INDEX idx_buildings_property_manager ON buildings(property_manager_id);

-- Units
CREATE INDEX idx_units_building ON units(building_id);
CREATE INDEX idx_units_available ON units(is_available);

-- Leases
CREATE INDEX idx_leases_unit ON leases(unit_id);
CREATE INDEX idx_leases_tenant ON leases(tenant_id);
CREATE INDEX idx_leases_active ON leases(is_active);
CREATE INDEX idx_leases_dates ON leases(start_date, end_date);
CREATE INDEX idx_leases_escalation ON leases(next_escalation_date) WHERE has_escalation = TRUE;

-- Invoices
CREATE INDEX idx_invoices_lease ON invoices(lease_id);
CREATE INDEX idx_invoices_tenant ON invoices(tenant_id);
CREATE INDEX idx_invoices_status ON invoices(status);
CREATE INDEX idx_invoices_due_date ON invoices(due_date);
CREATE INDEX idx_invoices_billing_period ON invoices(billing_period_start, billing_period_end);

-- Transactions
CREATE INDEX idx_transactions_invoice ON transactions(invoice_id);
CREATE INDEX idx_transactions_tenant ON transactions(tenant_id);
CREATE INDEX idx_transactions_external_id ON transactions(external_transaction_id);
CREATE INDEX idx_transactions_created ON transactions(created_at);

-- Audit Log
CREATE INDEX idx_audit_log_table_record ON audit_log(table_name, record_id);
CREATE INDEX idx_audit_log_changed_by ON audit_log(changed_by);
CREATE INDEX idx_audit_log_changed_at ON audit_log(changed_at);

-- ============================================================================
-- COMMENTS FOR DOCUMENTATION
-- ============================================================================

COMMENT ON TABLE buildings IS 'Commercial buildings managed by the platform';
COMMENT ON TABLE units IS 'Individual rentable spaces within buildings';
COMMENT ON TABLE leases IS 'Lease agreements between tenants and property owners';
COMMENT ON TABLE invoices IS 'Monthly billing invoices generated for tenants';
COMMENT ON TABLE transactions IS 'Immutable financial transaction ledger';
COMMENT ON TABLE audit_log IS 'Audit trail for compliance and manual overrides';

COMMENT ON COLUMN leases.cam_percentage IS 'Tenant share of Common Area Maintenance (0.0 to 1.0)';
COMMENT ON COLUMN invoices.total_amount IS 'Total amount due = base_rent + CAM + other charges';
COMMENT ON COLUMN transactions.amount IS 'Transaction amount (positive for payments, negative for refunds)';

-- Initial Seed Data for Demo Profiles
-- IMPORTANT: You must replace these UUIDs with the ones from your Supabase Auth tab
INSERT INTO public.profiles (id, role, full_name)
VALUES 
  ('255354ea-938c-4307-bd9d-a746402b3107', 'admin', 'System Admin'),
  ('ca944b25-3e68-43dd-a4d6-f2ac35e31341', 'property_manager', 'Building Manager'),
  ('b2a4d19e-c9a5-49c0-9e83-56b7fde60a41', 'tenant', 'Demo Tenant');