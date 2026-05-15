-- ============================================================================
-- DATABASE TRIGGERS
-- ============================================================================
-- Purpose: Automated workflows, audit logging, and data integrity
-- ============================================================================

-- ============================================================================
-- UPDATED_AT TIMESTAMP TRIGGERS
-- ============================================================================

-- Function to automatically update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Apply to all tables with updated_at column
CREATE TRIGGER update_profiles_updated_at
    BEFORE UPDATE ON profiles
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_buildings_updated_at
    BEFORE UPDATE ON buildings
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_units_updated_at
    BEFORE UPDATE ON units
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_leases_updated_at
    BEFORE UPDATE ON leases
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_invoices_updated_at
    BEFORE UPDATE ON invoices
    FOR EACH ROW
    EXECUTE FUNCTION update_updated_at_column();

-- ============================================================================
-- AUDIT LOG TRIGGERS
-- ============================================================================

-- Function to log changes to critical tables
CREATE OR REPLACE FUNCTION log_audit_changes()
RETURNS TRIGGER AS $$
DECLARE
    changed_by_id UUID;
BEGIN
    -- Get the current user ID (from Supabase auth context)
    changed_by_id := auth.uid();
    
    -- Log the change based on operation type
    IF (TG_OP = 'DELETE') THEN
        INSERT INTO audit_log (
            table_name,
            record_id,
            action,
            old_values,
            new_values,
            changed_by,
            changed_at
        ) VALUES (
            TG_TABLE_NAME,
            OLD.id,
            'DELETE',
            row_to_json(OLD),
            NULL,
            changed_by_id,
            NOW()
        );
        RETURN OLD;
        
    ELSIF (TG_OP = 'UPDATE') THEN
        INSERT INTO audit_log (
            table_name,
            record_id,
            action,
            old_values,
            new_values,
            changed_by,
            changed_at
        ) VALUES (
            TG_TABLE_NAME,
            NEW.id,
            'UPDATE',
            row_to_json(OLD),
            row_to_json(NEW),
            changed_by_id,
            NOW()
        );
        RETURN NEW;
        
    ELSIF (TG_OP = 'INSERT') THEN
        INSERT INTO audit_log (
            table_name,
            record_id,
            action,
            old_values,
            new_values,
            changed_by,
            changed_at
        ) VALUES (
            TG_TABLE_NAME,
            NEW.id,
            'INSERT',
            NULL,
            row_to_json(NEW),
            changed_by_id,
            NOW()
        );
        RETURN NEW;
    END IF;
    
    RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Apply audit logging to critical tables
CREATE TRIGGER audit_leases_changes
    AFTER INSERT OR UPDATE OR DELETE ON leases
    FOR EACH ROW
    EXECUTE FUNCTION log_audit_changes();

CREATE TRIGGER audit_invoices_changes
    AFTER INSERT OR UPDATE OR DELETE ON invoices
    FOR EACH ROW
    EXECUTE FUNCTION log_audit_changes();

CREATE TRIGGER audit_transactions_changes
    AFTER INSERT OR UPDATE OR DELETE ON transactions
    FOR EACH ROW
    EXECUTE FUNCTION log_audit_changes();

-- ============================================================================
-- SPECIAL AUDIT TRIGGER FOR MANUAL RENT OVERRIDES
-- ============================================================================

-- Function to detect and log manual rent amount overrides
CREATE OR REPLACE FUNCTION log_rent_override()
RETURNS TRIGGER AS $$
DECLARE
    expected_base_rent NUMERIC(15, 2);
    changed_by_id UUID;
BEGIN
    changed_by_id := auth.uid();
    
    -- Only check on UPDATE operations
    IF (TG_OP = 'UPDATE') THEN
        -- Get the expected base rent from the lease
        SELECT base_rent INTO expected_base_rent
        FROM leases
        WHERE id = NEW.lease_id;
        
        -- Check if base_rent_amount was manually changed and differs from lease
        IF (OLD.base_rent_amount != NEW.base_rent_amount AND 
            NEW.base_rent_amount != expected_base_rent) THEN
            
            -- Log this as a special audit entry with reason
            INSERT INTO audit_log (
                table_name,
                record_id,
                action,
                old_values,
                new_values,
                changed_by,
                changed_at,
                reason
            ) VALUES (
                'invoices',
                NEW.id,
                'MANUAL_RENT_OVERRIDE',
                jsonb_build_object(
                    'old_base_rent_amount', OLD.base_rent_amount,
                    'expected_base_rent', expected_base_rent
                ),
                jsonb_build_object(
                    'new_base_rent_amount', NEW.base_rent_amount
                ),
                changed_by_id,
                NOW(),
                'Administrator manually overrode base rent amount'
            );
        END IF;
    END IF;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER detect_rent_override
    AFTER UPDATE ON invoices
    FOR EACH ROW
    EXECUTE FUNCTION log_rent_override();

-- ============================================================================
-- INVOICE TOTAL CALCULATION TRIGGER
-- ============================================================================

-- Function to automatically calculate invoice total
CREATE OR REPLACE FUNCTION calculate_invoice_total()
RETURNS TRIGGER AS $$
BEGIN
    -- Calculate total_amount as sum of all components
    NEW.total_amount := COALESCE(NEW.base_rent_amount, 0) + 
                       COALESCE(NEW.cam_amount, 0) + 
                       COALESCE(NEW.other_charges, 0);
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER calculate_invoice_total_trigger
    BEFORE INSERT OR UPDATE ON invoices
    FOR EACH ROW
    EXECUTE FUNCTION calculate_invoice_total();

-- ============================================================================
-- INVOICE STATUS UPDATE TRIGGER
-- ============================================================================

-- Function to automatically update invoice status based on payment
CREATE OR REPLACE FUNCTION update_invoice_status()
RETURNS TRIGGER AS $$
BEGIN
    -- If fully paid, mark as paid
    IF (NEW.amount_paid >= NEW.total_amount) THEN
        NEW.status := 'paid';
    
    -- If past due date and not paid, mark as past_due
    ELSIF (NEW.due_date < CURRENT_DATE AND NEW.status = 'open') THEN
        NEW.status := 'past_due';
    
    -- If has partial payment and was draft, mark as open
    ELSIF (NEW.amount_paid > 0 AND NEW.status = 'draft') THEN
        NEW.status := 'open';
    END IF;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_invoice_status_trigger
    BEFORE UPDATE ON invoices
    FOR EACH ROW
    EXECUTE FUNCTION update_invoice_status();

-- ============================================================================
-- TRANSACTION IMMUTABILITY TRIGGER
-- ============================================================================

-- Function to prevent updates or deletes on transactions (immutable ledger)
CREATE OR REPLACE FUNCTION prevent_transaction_modification()
RETURNS TRIGGER AS $$
BEGIN
    -- Only allow if user is admin
    IF NOT auth.is_admin() THEN
        RAISE EXCEPTION 'Transactions are immutable and cannot be modified or deleted';
    END IF;
    
    -- Even for admins, log the modification
    RAISE NOTICE 'Admin % modified transaction %', auth.uid(), OLD.id;
    
    RETURN OLD;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER prevent_transaction_update
    BEFORE UPDATE ON transactions
    FOR EACH ROW
    EXECUTE FUNCTION prevent_transaction_modification();

CREATE TRIGGER prevent_transaction_delete
    BEFORE DELETE ON transactions
    FOR EACH ROW
    EXECUTE FUNCTION prevent_transaction_modification();

-- ============================================================================
-- TRANSACTION TO INVOICE RECONCILIATION TRIGGER
-- ============================================================================

-- Function to update invoice amount_paid when transaction is added
CREATE OR REPLACE FUNCTION reconcile_invoice_payment()
RETURNS TRIGGER AS $$
DECLARE
    payment_amount NUMERIC(15, 2);
BEGIN
    -- Only process payment and refund transactions
    IF (NEW.transaction_type IN ('payment', 'refund')) THEN
        
        -- Calculate the payment amount (positive for payments, negative for refunds)
        IF (NEW.transaction_type = 'payment') THEN
            payment_amount := NEW.amount;
        ELSE
            payment_amount := -1 * ABS(NEW.amount);
        END IF;
        
        -- Update the invoice's amount_paid
        UPDATE invoices
        SET amount_paid = amount_paid + payment_amount
        WHERE id = NEW.invoice_id;
        
    END IF;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER reconcile_payment_trigger
    AFTER INSERT ON transactions
    FOR EACH ROW
    EXECUTE FUNCTION reconcile_invoice_payment();

-- ============================================================================
-- LEASE ESCALATION TRIGGER
-- ============================================================================

-- Function to update next_escalation_date after escalation is applied
CREATE OR REPLACE FUNCTION update_next_escalation_date()
RETURNS TRIGGER AS $$
BEGIN
    -- If escalation was applied (base_rent changed and has_escalation is true)
    IF (NEW.has_escalation = TRUE AND 
        OLD.base_rent != NEW.base_rent AND
        NEW.escalation_frequency_months IS NOT NULL) THEN
        
        -- Calculate next escalation date
        NEW.next_escalation_date := NEW.next_escalation_date + 
            (NEW.escalation_frequency_months || ' months')::INTERVAL;
    END IF;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_escalation_date_trigger
    BEFORE UPDATE ON leases
    FOR EACH ROW
    EXECUTE FUNCTION update_next_escalation_date();

-- ============================================================================
-- UNIT AVAILABILITY TRIGGER
-- ============================================================================

-- Function to update unit availability based on active leases
CREATE OR REPLACE FUNCTION update_unit_availability()
RETURNS TRIGGER AS $$
BEGIN
    -- When a lease becomes active, mark unit as unavailable
    IF (TG_OP = 'INSERT' OR TG_OP = 'UPDATE') THEN
        IF (NEW.is_active = TRUE AND NEW.start_date <= CURRENT_DATE AND NEW.end_date >= CURRENT_DATE) THEN
            UPDATE units
            SET is_available = FALSE
            WHERE id = NEW.unit_id;
        END IF;
    END IF;
    
    -- When a lease ends, check if unit should be available
    IF (TG_OP = 'UPDATE' OR TG_OP = 'DELETE') THEN
        -- Check if there are any other active leases for this unit
        IF NOT EXISTS (
            SELECT 1 FROM leases
            WHERE unit_id = COALESCE(NEW.unit_id, OLD.unit_id)
            AND is_active = TRUE
            AND start_date <= CURRENT_DATE
            AND end_date >= CURRENT_DATE
            AND id != COALESCE(NEW.id, OLD.id)
        ) THEN
            UPDATE units
            SET is_available = TRUE
            WHERE id = COALESCE(NEW.unit_id, OLD.unit_id);
        END IF;
    END IF;
    
    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER update_unit_availability_trigger
    AFTER INSERT OR UPDATE OR DELETE ON leases
    FOR EACH ROW
    EXECUTE FUNCTION update_unit_availability();

-- ============================================================================
-- INVOICE NUMBER GENERATION TRIGGER
-- ============================================================================

-- Function to auto-generate invoice numbers
CREATE OR REPLACE FUNCTION generate_invoice_number()
RETURNS TRIGGER AS $$
DECLARE
    year_month TEXT;
    sequence_num INTEGER;
BEGIN
    -- Only generate if invoice_number is not provided
    IF (NEW.invoice_number IS NULL OR NEW.invoice_number = '') THEN
        -- Format: INV-YYYYMM-XXXX
        year_month := TO_CHAR(NEW.billing_period_start, 'YYYYMM');
        
        -- Get the next sequence number for this month
        SELECT COALESCE(MAX(
            CAST(SUBSTRING(invoice_number FROM 'INV-[0-9]{6}-([0-9]+)') AS INTEGER)
        ), 0) + 1
        INTO sequence_num
        FROM invoices
        WHERE invoice_number LIKE 'INV-' || year_month || '-%';
        
        -- Generate the invoice number
        NEW.invoice_number := 'INV-' || year_month || '-' || LPAD(sequence_num::TEXT, 4, '0');
    END IF;
    
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER generate_invoice_number_trigger
    BEFORE INSERT ON invoices
    FOR EACH ROW
    EXECUTE FUNCTION generate_invoice_number();

-- ============================================================================
-- COMMENTS
-- ============================================================================

COMMENT ON FUNCTION update_updated_at_column() IS 'Automatically updates the updated_at timestamp on row modification';
COMMENT ON FUNCTION log_audit_changes() IS 'Logs all changes to critical tables for compliance and audit trail';
COMMENT ON FUNCTION log_rent_override() IS 'Specifically tracks manual rent amount overrides by administrators';
COMMENT ON FUNCTION calculate_invoice_total() IS 'Automatically calculates invoice total from components';
COMMENT ON FUNCTION update_invoice_status() IS 'Automatically updates invoice status based on payment and due date';
COMMENT ON FUNCTION prevent_transaction_modification() IS 'Enforces immutability of transaction ledger';
COMMENT ON FUNCTION reconcile_invoice_payment() IS 'Updates invoice amount_paid when transactions are recorded';
COMMENT ON FUNCTION update_next_escalation_date() IS 'Calculates next escalation date after rent increase is applied';
COMMENT ON FUNCTION update_unit_availability() IS 'Automatically manages unit availability based on active leases';
COMMENT ON FUNCTION generate_invoice_number() IS 'Auto-generates sequential invoice numbers in format INV-YYYYMM-XXXX';
