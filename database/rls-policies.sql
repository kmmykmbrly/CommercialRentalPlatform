-- ============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================================
-- Purpose: Multi-tenant data isolation using PostgreSQL RLS
-- Security Model:
--   - Admins: Full access to all data
--   - Property Managers: Access to buildings they manage and related data
--   - Tenants: Access only to their own leases, invoices, and transactions
-- ============================================================================

-- ============================================================================
-- ENABLE RLS ON ALL TABLES
-- ============================================================================

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE buildings ENABLE ROW LEVEL SECURITY;
ALTER TABLE units ENABLE ROW LEVEL SECURITY;
ALTER TABLE leases ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE lease_documents ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- HELPER FUNCTIONS FOR RLS
-- ============================================================================

-- Get current user's role from profiles table
CREATE OR REPLACE FUNCTION auth.user_role()
RETURNS user_role AS $$
    SELECT role FROM profiles WHERE id = auth.uid()
$$ LANGUAGE SQL STABLE SECURITY DEFINER;

-- Check if current user is an admin
CREATE OR REPLACE FUNCTION auth.is_admin()
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1 FROM profiles 
        WHERE id = auth.uid() AND role = 'admin'
    )
$$ LANGUAGE SQL STABLE SECURITY DEFINER;

-- Check if current user is a property manager
CREATE OR REPLACE FUNCTION auth.is_property_manager()
RETURNS BOOLEAN AS $$
    SELECT EXISTS (
        SELECT 1 FROM profiles 
        WHERE id = auth.uid() AND role = 'property_manager'
    )
$$ LANGUAGE SQL STABLE SECURITY DEFINER;

-- Get buildings managed by current property manager
CREATE OR REPLACE FUNCTION auth.managed_building_ids()
RETURNS SETOF UUID AS $$
    SELECT id FROM buildings 
    WHERE property_manager_id = auth.uid()
$$ LANGUAGE SQL STABLE SECURITY DEFINER;

-- ============================================================================
-- PROFILES TABLE POLICIES
-- ============================================================================

-- Users can view their own profile
CREATE POLICY "Users can view own profile"
    ON profiles FOR SELECT
    USING (id = auth.uid());

-- Admins can view all profiles
CREATE POLICY "Admins can view all profiles"
    ON profiles FOR SELECT
    USING (auth.is_admin());

-- Property managers can view tenant profiles in their buildings
CREATE POLICY "Property managers can view their tenants"
    ON profiles FOR SELECT
    USING (
        auth.is_property_manager() AND
        EXISTS (
            SELECT 1 FROM leases l
            JOIN units u ON l.unit_id = u.id
            WHERE l.tenant_id = profiles.id
            AND u.building_id IN (SELECT auth.managed_building_ids())
        )
    );

-- Users can update their own profile
CREATE POLICY "Users can update own profile"
    ON profiles FOR UPDATE
    USING (id = auth.uid())
    WITH CHECK (id = auth.uid());

-- Admins can update any profile
CREATE POLICY "Admins can update all profiles"
    ON profiles FOR UPDATE
    USING (auth.is_admin())
    WITH CHECK (auth.is_admin());

-- ============================================================================
-- BUILDINGS TABLE POLICIES
-- ============================================================================

-- Admins can do everything with buildings
CREATE POLICY "Admins full access to buildings"
    ON buildings FOR ALL
    USING (auth.is_admin())
    WITH CHECK (auth.is_admin());

-- Property managers can view buildings they manage
CREATE POLICY "Property managers can view their buildings"
    ON buildings FOR SELECT
    USING (property_manager_id = auth.uid());

-- Property managers can update buildings they manage
CREATE POLICY "Property managers can update their buildings"
    ON buildings FOR UPDATE
    USING (property_manager_id = auth.uid())
    WITH CHECK (property_manager_id = auth.uid());

-- Tenants can view buildings where they have active leases
CREATE POLICY "Tenants can view their buildings"
    ON buildings FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM leases l
            JOIN units u ON l.unit_id = u.id
            WHERE u.building_id = buildings.id
            AND l.tenant_id = auth.uid()
            AND l.is_active = TRUE
        )
    );

-- ============================================================================
-- UNITS TABLE POLICIES
-- ============================================================================

-- Admins can do everything with units
CREATE POLICY "Admins full access to units"
    ON units FOR ALL
    USING (auth.is_admin())
    WITH CHECK (auth.is_admin());

-- Property managers can view units in their buildings
CREATE POLICY "Property managers can view their units"
    ON units FOR SELECT
    USING (building_id IN (SELECT auth.managed_building_ids()));

-- Property managers can manage units in their buildings
CREATE POLICY "Property managers can manage their units"
    ON units FOR ALL
    USING (building_id IN (SELECT auth.managed_building_ids()))
    WITH CHECK (building_id IN (SELECT auth.managed_building_ids()));

-- Tenants can view units they lease
CREATE POLICY "Tenants can view their units"
    ON units FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM leases
            WHERE leases.unit_id = units.id
            AND leases.tenant_id = auth.uid()
            AND leases.is_active = TRUE
        )
    );

-- ============================================================================
-- LEASES TABLE POLICIES
-- ============================================================================

-- Admins can do everything with leases
CREATE POLICY "Admins full access to leases"
    ON leases FOR ALL
    USING (auth.is_admin())
    WITH CHECK (auth.is_admin());

-- Property managers can view leases in their buildings
CREATE POLICY "Property managers can view their leases"
    ON leases FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM units
            WHERE units.id = leases.unit_id
            AND units.building_id IN (SELECT auth.managed_building_ids())
        )
    );

-- Property managers can manage leases in their buildings
CREATE POLICY "Property managers can manage their leases"
    ON leases FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM units
            WHERE units.id = leases.unit_id
            AND units.building_id IN (SELECT auth.managed_building_ids())
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM units
            WHERE units.id = leases.unit_id
            AND units.building_id IN (SELECT auth.managed_building_ids())
        )
    );

-- Tenants can view only their own leases
CREATE POLICY "Tenants can view own leases"
    ON leases FOR SELECT
    USING (tenant_id = auth.uid());

-- ============================================================================
-- INVOICES TABLE POLICIES
-- ============================================================================

-- Admins can do everything with invoices
CREATE POLICY "Admins full access to invoices"
    ON invoices FOR ALL
    USING (auth.is_admin())
    WITH CHECK (auth.is_admin());

-- Property managers can view invoices for their buildings
CREATE POLICY "Property managers can view their invoices"
    ON invoices FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM leases l
            JOIN units u ON l.unit_id = u.id
            WHERE l.id = invoices.lease_id
            AND u.building_id IN (SELECT auth.managed_building_ids())
        )
    );

-- Property managers can manage invoices for their buildings
CREATE POLICY "Property managers can manage their invoices"
    ON invoices FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM leases l
            JOIN units u ON l.unit_id = u.id
            WHERE l.id = invoices.lease_id
            AND u.building_id IN (SELECT auth.managed_building_ids())
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM leases l
            JOIN units u ON l.unit_id = u.id
            WHERE l.id = invoices.lease_id
            AND u.building_id IN (SELECT auth.managed_building_ids())
        )
    );

-- Tenants can view only their own invoices
CREATE POLICY "Tenants can view own invoices"
    ON invoices FOR SELECT
    USING (tenant_id = auth.uid());

-- ============================================================================
-- TRANSACTIONS TABLE POLICIES
-- ============================================================================

-- Admins can view all transactions
CREATE POLICY "Admins can view all transactions"
    ON transactions FOR SELECT
    USING (auth.is_admin());

-- Property managers can view transactions for their buildings
CREATE POLICY "Property managers can view their transactions"
    ON transactions FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM invoices i
            JOIN leases l ON i.lease_id = l.id
            JOIN units u ON l.unit_id = u.id
            WHERE i.id = transactions.invoice_id
            AND u.building_id IN (SELECT auth.managed_building_ids())
        )
    );

-- Tenants can view only their own transactions
CREATE POLICY "Tenants can view own transactions"
    ON transactions FOR SELECT
    USING (tenant_id = auth.uid());

-- Only admins and property managers can insert transactions
CREATE POLICY "Admins and managers can insert transactions"
    ON transactions FOR INSERT
    WITH CHECK (
        auth.is_admin() OR
        (
            auth.is_property_manager() AND
            EXISTS (
                SELECT 1 FROM invoices i
                JOIN leases l ON i.lease_id = l.id
                JOIN units u ON l.unit_id = u.id
                WHERE i.id = transactions.invoice_id
                AND u.building_id IN (SELECT auth.managed_building_ids())
            )
        )
    );

-- Transactions are immutable - no updates or deletes allowed
-- (This is enforced at the application level and via triggers)

-- ============================================================================
-- AUDIT_LOG TABLE POLICIES
-- ============================================================================

-- Admins can view all audit logs
CREATE POLICY "Admins can view all audit logs"
    ON audit_log FOR SELECT
    USING (auth.is_admin());

-- Property managers can view audit logs for their buildings
CREATE POLICY "Property managers can view their audit logs"
    ON audit_log FOR SELECT
    USING (
        auth.is_property_manager() AND
        (
            -- Audit logs for buildings they manage
            (table_name = 'buildings' AND record_id IN (SELECT auth.managed_building_ids()))
            OR
            -- Audit logs for units in their buildings
            (table_name = 'units' AND EXISTS (
                SELECT 1 FROM units WHERE id = record_id 
                AND building_id IN (SELECT auth.managed_building_ids())
            ))
            OR
            -- Audit logs for leases in their buildings
            (table_name = 'leases' AND EXISTS (
                SELECT 1 FROM leases l
                JOIN units u ON l.unit_id = u.id
                WHERE l.id = record_id
                AND u.building_id IN (SELECT auth.managed_building_ids())
            ))
        )
    );

-- Only system can insert audit logs (via triggers)
-- No manual inserts, updates, or deletes

-- ============================================================================
-- LEASE_DOCUMENTS TABLE POLICIES
-- ============================================================================

-- Admins can do everything with documents
CREATE POLICY "Admins full access to documents"
    ON lease_documents FOR ALL
    USING (auth.is_admin())
    WITH CHECK (auth.is_admin());

-- Property managers can manage documents for their buildings
CREATE POLICY "Property managers can manage their documents"
    ON lease_documents FOR ALL
    USING (
        EXISTS (
            SELECT 1 FROM leases l
            JOIN units u ON l.unit_id = u.id
            WHERE l.id = lease_documents.lease_id
            AND u.building_id IN (SELECT auth.managed_building_ids())
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1 FROM leases l
            JOIN units u ON l.unit_id = u.id
            WHERE l.id = lease_documents.lease_id
            AND u.building_id IN (SELECT auth.managed_building_ids())
        )
    );

-- Tenants can view documents for their own leases
CREATE POLICY "Tenants can view own lease documents"
    ON lease_documents FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM leases
            WHERE leases.id = lease_documents.lease_id
            AND leases.tenant_id = auth.uid()
        )
    );

-- ============================================================================
-- GRANT PERMISSIONS
-- ============================================================================

-- Grant authenticated users access to tables
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- Grant service role full access (for Edge Functions)
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- ============================================================================
-- TESTING RLS POLICIES
-- ============================================================================

-- To test RLS policies, you can use:
-- SET ROLE authenticated;
-- SET request.jwt.claim.sub = '<user_uuid>';
-- Then run your queries to verify access control
