-- ============================================================================
-- DATABASE FUNCTIONS
-- ============================================================================
-- Purpose: Reusable business logic functions for complex calculations
-- ============================================================================

-- ============================================================================
-- PRO-RATA RENT CALCULATION
-- ============================================================================

-- Calculate pro-rated rent for partial month
CREATE OR REPLACE FUNCTION calculate_prorated_rent(
    p_base_rent NUMERIC(15, 2),
    p_billing_start DATE,
    p_billing_end DATE,
    p_lease_start DATE,
    p_lease_end DATE
)
RETURNS NUMERIC(15, 2) AS $$
DECLARE
    actual_start DATE;
    actual_end DATE;
    days_in_month INTEGER;
    days_occupied INTEGER;
    prorated_amount NUMERIC(15, 2);
BEGIN
    -- Determine the actual occupancy period within the billing period
    actual_start := GREATEST(p_billing_start, p_lease_start);
    actual_end := LEAST(p_billing_end, p_lease_end);
    
    -- If no overlap, return 0
    IF (actual_start > actual_end) THEN
        RETURN 0.00;
    END IF;
    
    -- Calculate days in the billing month
    days_in_month := EXTRACT(DAY FROM (DATE_TRUNC('month', p_billing_start) + INTERVAL '1 month' - INTERVAL '1 day'));
    
    -- Calculate days occupied
    days_occupied := (actual_end - actual_start) + 1;
    
    -- Calculate pro-rated amount
    prorated_amount := (p_base_rent / days_in_month) * days_occupied;
    
    -- Round to 2 decimal places
    RETURN ROUND(prorated_amount, 2);
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- ============================================================================
-- CAM CALCULATION
-- ============================================================================

-- Calculate CAM (Common Area Maintenance) charge for a tenant
CREATE OR REPLACE FUNCTION calculate_cam_charge(
    p_lease_id UUID,
    p_billing_start DATE,
    p_billing_end DATE
)
RETURNS NUMERIC(15, 2) AS $$
DECLARE
    v_lease RECORD;
    v_building RECORD;
    v_cam_charge NUMERIC(15, 2);
    v_days_in_period INTEGER;
    v_days_in_month INTEGER;
BEGIN
    -- Get lease details
    SELECT l.*, u.building_id
    INTO v_lease
    FROM leases l
    JOIN units u ON l.unit_id = u.id
    WHERE l.id = p_lease_id;
    
    -- If not NNN lease or no CAM percentage, return 0
    IF (v_lease.lease_type != 'nnn' OR v_lease.cam_percentage IS NULL) THEN
        RETURN 0.00;
    END IF;
    
    -- Get building CAM total
    SELECT monthly_cam_total
    INTO v_building
    FROM buildings
    WHERE id = v_lease.building_id;
    
    -- Calculate base CAM charge (tenant's percentage share)
    v_cam_charge := v_building.monthly_cam_total * v_lease.cam_percentage;
    
    -- Pro-rate if partial month
    v_days_in_period := (p_billing_end - p_billing_start) + 1;
    v_days_in_month := EXTRACT(DAY FROM (DATE_TRUNC('month', p_billing_start) + INTERVAL '1 month' - INTERVAL '1 day'));
    
    IF (v_days_in_period < v_days_in_month) THEN
        v_cam_charge := (v_cam_charge / v_days_in_month) * v_days_in_period;
    END IF;
    
    RETURN ROUND(v_cam_charge, 2);
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================================================
-- ESCALATION CALCULATION
-- ============================================================================

-- Calculate new rent after escalation
CREATE OR REPLACE FUNCTION calculate_escalated_rent(
    p_current_rent NUMERIC(15, 2),
    p_escalation_type escalation_type,
    p_escalation_value NUMERIC(10, 4)
)
RETURNS NUMERIC(15, 2) AS $$
DECLARE
    new_rent NUMERIC(15, 2);
BEGIN
    CASE p_escalation_type
        WHEN 'fixed_amount' THEN
            -- Add fixed dollar amount
            new_rent := p_current_rent + p_escalation_value;
            
        WHEN 'percentage' THEN
            -- Increase by percentage (e.g., 0.03 for 3%)
            new_rent := p_current_rent * (1 + p_escalation_value);
            
        WHEN 'cpi_index' THEN
            -- CPI-based increase (would need external CPI data)
            -- For now, treat as percentage
            new_rent := p_current_rent * (1 + p_escalation_value);
            
        ELSE
            new_rent := p_current_rent;
    END CASE;
    
    RETURN ROUND(new_rent, 2);
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- ============================================================================
-- APPLY LEASE ESCALATIONS
-- ============================================================================

-- Apply escalations to all eligible leases
CREATE OR REPLACE FUNCTION apply_lease_escalations()
RETURNS TABLE(lease_id UUID, old_rent NUMERIC, new_rent NUMERIC) AS $$
BEGIN
    RETURN QUERY
    UPDATE leases
    SET base_rent = calculate_escalated_rent(base_rent, escalation_type, escalation_value)
    WHERE has_escalation = TRUE
    AND next_escalation_date <= CURRENT_DATE
    AND is_active = TRUE
    RETURNING id, base_rent AS old_rent, calculate_escalated_rent(base_rent, escalation_type, escalation_value) AS new_rent;
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- GET ACTIVE LEASES FOR BILLING
-- ============================================================================

-- Get all active leases that need billing for a given period
CREATE OR REPLACE FUNCTION get_leases_for_billing(
    p_billing_start DATE,
    p_billing_end DATE
)
RETURNS TABLE(
    lease_id UUID,
    tenant_id UUID,
    unit_id UUID,
    building_id UUID,
    base_rent NUMERIC(15, 2),
    cam_percentage NUMERIC(5, 4),
    lease_start DATE,
    lease_end DATE
) AS $$
BEGIN
    RETURN QUERY
    SELECT 
        l.id AS lease_id,
        l.tenant_id,
        l.unit_id,
        u.building_id,
        l.base_rent,
        l.cam_percentage,
        l.start_date AS lease_start,
        l.end_date AS lease_end
    FROM leases l
    JOIN units u ON l.unit_id = u.id
    WHERE l.is_active = TRUE
    AND l.start_date <= p_billing_end
    AND l.end_date >= p_billing_start;
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================================================
-- MARK OVERDUE INVOICES
-- ============================================================================

-- Mark all open invoices past their due date as past_due
CREATE OR REPLACE FUNCTION mark_overdue_invoices()
RETURNS TABLE(invoice_id UUID, tenant_id UUID, days_overdue INTEGER) AS $$
BEGIN
    RETURN QUERY
    UPDATE invoices
    SET status = 'past_due'
    WHERE status = 'open'
    AND due_date < CURRENT_DATE
    RETURNING id, tenant_id, (CURRENT_DATE - due_date)::INTEGER;
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- GET TENANT BALANCE
-- ============================================================================

-- Calculate total outstanding balance for a tenant
CREATE OR REPLACE FUNCTION get_tenant_balance(p_tenant_id UUID)
RETURNS NUMERIC(15, 2) AS $$
DECLARE
    total_balance NUMERIC(15, 2);
BEGIN
    SELECT COALESCE(SUM(total_amount - amount_paid), 0.00)
    INTO total_balance
    FROM invoices
    WHERE tenant_id = p_tenant_id
    AND status IN ('open', 'past_due');
    
    RETURN total_balance;
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================================================
-- GET BUILDING REVENUE SUMMARY
-- ============================================================================

-- Get revenue summary for a building
CREATE OR REPLACE FUNCTION get_building_revenue_summary(
    p_building_id UUID,
    p_start_date DATE,
    p_end_date DATE
)
RETURNS TABLE(
    total_billed NUMERIC(15, 2),
    total_collected NUMERIC(15, 2),
    total_outstanding NUMERIC(15, 2),
    collection_rate NUMERIC(5, 2)
) AS $$
BEGIN
    RETURN QUERY
    SELECT 
        COALESCE(SUM(i.total_amount), 0.00) AS total_billed,
        COALESCE(SUM(i.amount_paid), 0.00) AS total_collected,
        COALESCE(SUM(i.total_amount - i.amount_paid), 0.00) AS total_outstanding,
        CASE 
            WHEN SUM(i.total_amount) > 0 THEN
                ROUND((SUM(i.amount_paid) / SUM(i.total_amount) * 100), 2)
            ELSE 0.00
        END AS collection_rate
    FROM invoices i
    JOIN leases l ON i.lease_id = l.id
    JOIN units u ON l.unit_id = u.id
    WHERE u.building_id = p_building_id
    AND i.billing_period_start >= p_start_date
    AND i.billing_period_end <= p_end_date;
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================================================
-- RECONCILE PAYMENT
-- ============================================================================

-- Reconcile a payment from external processor
CREATE OR REPLACE FUNCTION reconcile_payment(
    p_invoice_id UUID,
    p_amount NUMERIC(15, 2),
    p_external_transaction_id TEXT,
    p_payment_method TEXT,
    p_processed_by UUID DEFAULT NULL
)
RETURNS UUID AS $$
DECLARE
    v_tenant_id UUID;
    v_transaction_id UUID;
BEGIN
    -- Get tenant_id from invoice
    SELECT tenant_id INTO v_tenant_id
    FROM invoices
    WHERE id = p_invoice_id;
    
    -- Insert transaction
    INSERT INTO transactions (
        invoice_id,
        tenant_id,
        transaction_type,
        amount,
        external_transaction_id,
        payment_method,
        processed_by
    ) VALUES (
        p_invoice_id,
        v_tenant_id,
        'payment',
        p_amount,
        p_external_transaction_id,
        p_payment_method,
        COALESCE(p_processed_by, auth.uid())
    )
    RETURNING id INTO v_transaction_id;
    
    -- The trigger will automatically update the invoice amount_paid
    
    RETURN v_transaction_id;
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- CHECK DUPLICATE INVOICE
-- ============================================================================

-- Check if an invoice already exists for a lease and billing period
CREATE OR REPLACE FUNCTION check_duplicate_invoice(
    p_lease_id UUID,
    p_billing_start DATE,
    p_billing_end DATE
)
RETURNS BOOLEAN AS $$
DECLARE
    invoice_exists BOOLEAN;
BEGIN
    SELECT EXISTS(
        SELECT 1 FROM invoices
        WHERE lease_id = p_lease_id
        AND billing_period_start = p_billing_start
        AND billing_period_end = p_billing_end
        AND status != 'cancelled'
    ) INTO invoice_exists;
    
    RETURN invoice_exists;
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================================================
-- GET TENANT PAYMENT HISTORY
-- ============================================================================

-- Get payment history for a tenant
CREATE OR REPLACE FUNCTION get_tenant_payment_history(
    p_tenant_id UUID,
    p_limit INTEGER DEFAULT 10
)
RETURNS TABLE(
    transaction_id UUID,
    invoice_number TEXT,
    amount NUMERIC(15, 2),
    payment_method TEXT,
    transaction_date TIMESTAMPTZ
) AS $$
BEGIN
    RETURN QUERY
    SELECT 
        t.id AS transaction_id,
        i.invoice_number,
        t.amount,
        t.payment_method,
        t.created_at AS transaction_date
    FROM transactions t
    JOIN invoices i ON t.invoice_id = i.id
    WHERE t.tenant_id = p_tenant_id
    AND t.transaction_type = 'payment'
    ORDER BY t.created_at DESC
    LIMIT p_limit;
END;
$$ LANGUAGE plpgsql STABLE;

-- ============================================================================
-- COMMENTS
-- ============================================================================

COMMENT ON FUNCTION calculate_prorated_rent IS 'Calculates pro-rated rent for partial month occupancy';
COMMENT ON FUNCTION calculate_cam_charge IS 'Calculates CAM charge based on tenant percentage share';
COMMENT ON FUNCTION calculate_escalated_rent IS 'Calculates new rent after applying escalation clause';
COMMENT ON FUNCTION apply_lease_escalations IS 'Applies escalations to all eligible leases';
COMMENT ON FUNCTION get_leases_for_billing IS 'Returns all active leases that need billing for a period';
COMMENT ON FUNCTION mark_overdue_invoices IS 'Marks all overdue invoices as past_due';
COMMENT ON FUNCTION get_tenant_balance IS 'Returns total outstanding balance for a tenant';
COMMENT ON FUNCTION get_building_revenue_summary IS 'Returns revenue summary for a building';
COMMENT ON FUNCTION reconcile_payment IS 'Records a payment transaction and updates invoice';
COMMENT ON FUNCTION check_duplicate_invoice IS 'Checks if invoice already exists for lease and period';
COMMENT ON FUNCTION get_tenant_payment_history IS 'Returns payment history for a tenant';
