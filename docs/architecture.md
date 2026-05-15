# Commercial Building Rental Platform - Architecture Guide

## Table of Contents
1. [System Overview](#system-overview)
2. [Architectural Decisions](#architectural-decisions)
3. [Data Flow](#data-flow)
4. [Security Model](#security-model)
5. [Scalability Considerations](#scalability-considerations)
6. [Deployment Guide](#deployment-guide)

---

## System Overview

### High-Level Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                         CLIENT LAYER                             │
│  (Web App, Mobile App, Admin Dashboard)                         │
└────────────────────────┬────────────────────────────────────────┘
                         │
                         │ HTTPS/REST
                         │
┌────────────────────────▼────────────────────────────────────────┐
│                    SUPABASE PLATFORM                             │
│                                                                   │
│  ┌─────────────────┐  ┌──────────────────┐  ┌────────────────┐ │
│  │  Supabase Auth  │  │  Edge Functions  │  │  PostgreSQL    │ │
│  │  (JWT + RLS)    │  │  (Node.js/Deno)  │  │  (with RLS)    │ │
│  └─────────────────┘  └──────────────────┘  └────────────────┘ │
│                                                                   │
│  ┌─────────────────┐  ┌──────────────────┐                      │
│  │  Storage        │  │  Webhooks        │                      │
│  │  (Documents)    │  │  (Events)        │                      │
│  └─────────────────┘  └──────────────────┘                      │
└───────────────────────────────────────────────────────────────┬─┘
                                                                 │
                         ┌───────────────────────────────────────┘
                         │
        ┌────────────────┼────────────────┐
        │                │                │
        ▼                ▼                ▼
┌──────────────┐  ┌──────────────┐  ┌──────────────┐
│   Stripe     │  │    Plaid     │  │  Resend/     │
│   (Payments) │  │    (ACH)     │  │  SendGrid    │
└──────────────┘  └──────────────┘  └──────────────┘
```

### Core Components

1. **Database Layer (PostgreSQL)**
   - Multi-tenant data with RLS
   - Immutable transaction ledger
   - Automated triggers for audit logging
   - Database functions for complex calculations

2. **Business Logic Layer (Edge Functions)**
   - Billing Engine: Monthly invoice generation
   - Payment Webhook: Payment reconciliation
   - Notification Handler: Email notifications

3. **Authentication & Authorization**
   - Supabase Auth with custom claims
   - Role-based access control (Admin, Property Manager, Tenant)
   - Row Level Security policies

4. **External Integrations**
   - Payment processors (Stripe, Plaid)
   - Email services (Resend, SendGrid)
   - Document storage (Supabase Storage)

---

## Architectural Decisions

### 1. Database Functions vs Edge Functions

**Decision Matrix:**

| Task Type | Implementation | Rationale |
|-----------|---------------|-----------|
| Atomic calculations (pro-rata, CAM) | Database Functions | - Transactional integrity<br>- Performance (no network overhead)<br>- Reusable across contexts |
| Orchestration (billing workflow) | Edge Functions | - Complex business logic<br>- External API calls<br>- Error handling & retries |
| Payment reconciliation | Hybrid | - DB function for atomic updates<br>- Edge function for webhook handling |
| Audit logging | Database Triggers | - Automatic & consistent<br>- Cannot be bypassed<br>- Transactional |

**Trade-offs:**
- ✅ **Pros**: Clear separation of concerns, optimal performance, maintainability
- ⚠️ **Cons**: Requires understanding both PostgreSQL and TypeScript

### 2. Row Level Security (RLS) for Multi-Tenancy

**Why RLS over Application-Level Filtering:**

1. **Security**: Enforced at database level, cannot be bypassed
2. **Simplicity**: No need for complex WHERE clauses in every query
3. **Performance**: PostgreSQL optimizes RLS policies
4. **Compliance**: Built-in audit trail

**Implementation Pattern:**
```sql
-- Example: Tenant can only see their own invoices
CREATE POLICY "Tenants can view own invoices"
    ON invoices FOR SELECT
    USING (tenant_id = auth.uid());
```

**Trade-offs:**
- ✅ **Pros**: Bulletproof security, reduced application complexity
- ⚠️ **Cons**: Requires careful policy design, debugging can be tricky

### 3. Immutable Transaction Ledger

**Design Principle:**
- Transactions are **append-only** (no updates or deletes)
- All financial changes create new transaction records
- Audit trail is complete and tamper-proof

**Implementation:**
```sql
-- Trigger prevents modifications
CREATE TRIGGER prevent_transaction_update
    BEFORE UPDATE ON transactions
    FOR EACH ROW
    EXECUTE FUNCTION prevent_transaction_modification();
```

**Trade-offs:**
- ✅ **Pros**: Complete audit trail, regulatory compliance, data integrity
- ⚠️ **Cons**: Storage grows over time (mitigated by archiving old data)

### 4. CRON-Based Billing vs Event-Driven

**Why CRON:**
- Predictable execution (1st of month)
- Batch processing efficiency
- Easier to monitor and debug
- Consistent timing for all tenants

**Alternative Considered:** Event-driven (trigger on lease start date)
- ❌ Rejected due to complexity and unpredictable load

### 5. Webhook-Based Notifications

**Why Webhooks over Database Triggers:**
- External API calls (email services)
- Async processing (doesn't block database)
- Retry logic and error handling
- Easier to test and debug

**Flow:**
```
Invoice Status Change → Database Webhook → Edge Function → Email Service
```

---

## Data Flow

### 1. Monthly Billing Flow

```
┌─────────────────────────────────────────────────────────────────┐
│ 1. CRON Trigger (1st of month)                                  │
└────────────────────────┬────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────┐
│ 2. Billing Engine Edge Function                                 │
│    - Apply lease escalations                                    │
│    - Get active leases                                          │
│    - Calculate pro-rata rent                                    │
│    - Calculate CAM charges                                      │
└────────────────────────┬────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────┐
│ 3. Database Functions                                           │
│    - calculate_prorated_rent()                                  │
│    - calculate_cam_charge()                                     │
│    - check_duplicate_invoice()                                  │
└────────────────────────┬────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────┐
│ 4. Insert Invoices                                              │
│    - Status: 'open'                                             │
│    - Trigger: generate_invoice_number()                         │
│    - Trigger: calculate_invoice_total()                         │
└────────────────────────┬────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────┐
│ 5. Database Webhook                                             │
│    - Detect status change (draft → open)                        │
│    - Trigger notification handler                               │
└────────────────────────┬────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────┐
│ 6. Notification Handler                                         │
│    - Send "New Invoice" email to tenant                         │
└─────────────────────────────────────────────────────────────────┘
```

### 2. Payment Reconciliation Flow

```
┌─────────────────────────────────────────────────────────────────┐
│ 1. Payment Processor (Stripe/Plaid)                             │
│    - Tenant makes payment                                       │
│    - Webhook triggered                                          │
└────────────────────────┬────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────┐
│ 2. Payment Webhook Edge Function                                │
│    - Verify webhook signature                                   │
│    - Parse payment event                                        │
│    - Extract invoice_id from metadata                           │
└────────────────────────┬────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────┐
│ 3. Database Function: reconcile_payment()                       │
│    - Insert transaction record                                  │
│    - Update invoice.amount_paid (via trigger)                   │
│    - Update invoice.status (via trigger)                        │
└────────────────────────┬────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────┐
│ 4. Audit Log Trigger                                            │
│    - Log transaction creation                                   │
│    - Log invoice update                                         │
└────────────────────────┬────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────┐
│ 5. Database Webhook                                             │
│    - Detect status change (open → paid)                         │
│    - Trigger notification handler                               │
└────────────────────────┬────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────┐
│ 6. Notification Handler                                         │
│    - Send "Payment Received" email to tenant                    │
└─────────────────────────────────────────────────────────────────┘
```

---

## Security Model

### 1. Authentication Flow

```
User Login → Supabase Auth → JWT Token → Custom Claims (role)
```

**JWT Payload:**
```json
{
  "sub": "user-uuid",
  "email": "tenant@example.com",
  "role": "tenant",
  "aud": "authenticated",
  "exp": 1234567890
}
```

### 2. Authorization Layers

| Layer | Mechanism | Purpose |
|-------|-----------|---------|
| **Network** | HTTPS/TLS | Encryption in transit |
| **Authentication** | Supabase Auth (JWT) | Identity verification |
| **Authorization** | RLS Policies | Data access control |
| **Application** | Edge Functions | Business logic enforcement |
| **Audit** | Triggers + audit_log | Compliance & forensics |

### 3. RLS Policy Examples

**Tenant Isolation:**
```sql
-- Tenants can only see their own invoices
CREATE POLICY "Tenants can view own invoices"
    ON invoices FOR SELECT
    USING (tenant_id = auth.uid());
```

**Property Manager Scope:**
```sql
-- Property managers can see invoices for their buildings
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
```

**Admin Override:**
```sql
-- Admins can see everything
CREATE POLICY "Admins full access to invoices"
    ON invoices FOR ALL
    USING (auth.is_admin())
    WITH CHECK (auth.is_admin());
```

### 4. Sensitive Data Handling

**Monetary Values:**
- Use `NUMERIC(15, 2)` for all currency fields
- Never use `FLOAT` or `DOUBLE` (precision loss)
- Always round to 2 decimal places

**Audit Trail:**
- All financial changes logged in `audit_log`
- Manual overrides flagged with special reason
- Immutable transaction ledger

**Secrets Management:**
- Store API keys in Supabase environment variables
- Never commit secrets to version control
- Rotate keys regularly

---

## Scalability Considerations

### 1. Database Performance

**Indexing Strategy:**
```sql
-- Critical indexes for query performance
CREATE INDEX idx_invoices_tenant ON invoices(tenant_id);
CREATE INDEX idx_invoices_status ON invoices(status);
CREATE INDEX idx_invoices_due_date ON invoices(due_date);
CREATE INDEX idx_transactions_invoice ON transactions(invoice_id);
```

**Query Optimization:**
- Use database functions for complex calculations
- Batch operations in Edge Functions
- Leverage PostgreSQL query planner

**Partitioning (Future):**
```sql
-- Partition invoices by year for large datasets
CREATE TABLE invoices_2024 PARTITION OF invoices
    FOR VALUES FROM ('2024-01-01') TO ('2025-01-01');
```

### 2. Edge Function Optimization

**Batch Processing:**
```typescript
// Process leases in batches to avoid timeouts
const BATCH_SIZE = 50;
for (let i = 0; i < leases.length; i += BATCH_SIZE) {
  const batch = leases.slice(i, i + BATCH_SIZE);
  await Promise.allSettled(batch.map(processLease));
}
```

**Timeout Handling:**
- Set reasonable timeouts (5-10 minutes)
- Implement retry logic for failed operations
- Use idempotency keys to prevent duplicates

### 3. Horizontal Scaling

**Supabase Auto-Scaling:**
- Database: Automatic read replicas
- Edge Functions: Serverless auto-scaling
- Storage: CDN distribution

**Load Distribution:**
- CRON jobs staggered across time zones
- Webhook processing distributed across instances
- Database connection pooling

### 4. Data Archival

**Strategy:**
```sql
-- Archive old transactions (older than 7 years)
CREATE TABLE transactions_archive (LIKE transactions);

-- Move old data
INSERT INTO transactions_archive
SELECT * FROM transactions
WHERE created_at < NOW() - INTERVAL '7 years';

DELETE FROM transactions
WHERE created_at < NOW() - INTERVAL '7 years';
```

---

## Deployment Guide

### 1. Initial Setup

```bash
# 1. Create Supabase project
supabase init

# 2. Link to remote project
supabase link --project-ref your-project-ref

# 3. Run database migrations
psql -h your-db-host -U postgres -d postgres -f database/schema.sql
psql -h your-db-host -U postgres -d postgres -f database/rls-policies.sql
psql -h your-db-host -U postgres -d postgres -f database/triggers.sql
psql -h your-db-host -U postgres -d postgres -f database/functions.sql

# 4. Deploy Edge Functions
supabase functions deploy billing-engine
supabase functions deploy payment-webhook
supabase functions deploy notification-handler
```

### 2. Environment Variables

**Supabase Dashboard → Settings → Edge Functions:**
```env
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
SUPABASE_WEBHOOK_SECRET=your-webhook-secret

# Payment Processors
STRIPE_WEBHOOK_SECRET=whsec_...
PLAID_WEBHOOK_SECRET=...

# Email Services
EMAIL_PROVIDER=resend
RESEND_API_KEY=re_...
FROM_EMAIL=billing@yourcompany.com
FROM_NAME=Property Management
```

### 3. CRON Setup

**Database → SQL Editor:**
```sql
-- Install pg_cron extension
CREATE EXTENSION IF NOT EXISTS pg_cron;

-- Schedule monthly billing (1st of month at 00:00 UTC)
SELECT cron.schedule(
  'monthly-billing',
  '0 0 1 * *',
  $$
  SELECT net.http_post(
    url := 'https://your-project.supabase.co/functions/v1/billing-engine',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key')
    )
  );
  $$
);

-- Schedule daily overdue check (every day at 09:00 UTC)
SELECT cron.schedule(
  'daily-overdue-check',
  '0 9 * * *',
  $$
  SELECT mark_overdue_invoices();
  $$
);
```

### 4. Webhook Configuration

**Supabase Dashboard → Database → Webhooks:**

1. **Invoice Status Changes:**
   - Table: `invoices`
   - Events: `UPDATE`
   - URL: `https://your-project.supabase.co/functions/v1/notification-handler`
   - Headers: `Authorization: Bearer YOUR_WEBHOOK_SECRET`

**Stripe Dashboard → Webhooks:**
- URL: `https://your-project.supabase.co/functions/v1/payment-webhook?processor=stripe`
- Events: `payment_intent.succeeded`, `payment_intent.payment_failed`, `charge.refunded`

**Plaid Dashboard → Webhooks:**
- URL: `https://your-project.supabase.co/functions/v1/payment-webhook?processor=plaid`
- Events: `TRANSFER`

### 5. Monitoring & Logging

**Supabase Dashboard → Logs:**
- Monitor Edge Function execution
- Track database query performance
- Review webhook delivery status

**Recommended Monitoring:**
- Set up alerts for failed billing runs
- Monitor payment reconciliation errors
- Track email delivery rates

---

## Maintenance & Operations

### 1. Regular Tasks

**Daily:**
- Monitor overdue invoices
- Review failed payment webhooks
- Check email delivery logs

**Monthly:**
- Verify billing run completion
- Reconcile payment totals
- Review audit logs for anomalies

**Quarterly:**
- Database performance tuning
- Index optimization
- Archive old data

### 2. Troubleshooting

**Common Issues:**

1. **Billing run fails:**
   - Check Edge Function logs
   - Verify database functions are working
   - Ensure CRON job is scheduled correctly

2. **Payment not reconciled:**
   - Verify webhook signature
   - Check invoice_id in payment metadata
   - Review transaction logs

3. **Email not sent:**
   - Verify email provider API key
   - Check webhook delivery status
   - Review notification handler logs

### 3. Backup & Recovery

**Database Backups:**
- Supabase automatic daily backups
- Point-in-time recovery available
- Manual backups before major changes

**Disaster Recovery:**
1. Restore database from backup
2. Redeploy Edge Functions
3. Reconfigure webhooks
4. Verify CRON schedules

---

## Future Enhancements

### Potential Improvements

1. **Advanced Reporting:**
   - Revenue analytics dashboard
   - Tenant payment history reports
   - Building occupancy metrics

2. **Payment Plans:**
   - Installment payment support
   - Automatic payment scheduling
   - Payment plan tracking

3. **Late Fee Automation:**
   - Automatic late fee calculation
   - Configurable grace periods
   - Late fee invoice generation

4. **Multi-Currency Support:**
   - Currency conversion
   - Multi-currency invoicing
   - Exchange rate tracking

5. **Mobile App:**
   - Tenant mobile app for payments
   - Push notifications
   - Document viewing

---

## Conclusion

This architecture provides a solid foundation for a commercial building rental platform with:

✅ **Security**: Multi-tenant isolation with RLS  
✅ **Scalability**: Serverless architecture with auto-scaling  
✅ **Reliability**: Immutable ledger and comprehensive audit trail  
✅ **Automation**: CRON-based billing and webhook-driven workflows  
✅ **Compliance**: Complete audit logging and financial precision  

The system is production-ready and can scale to thousands of tenants and buildings.
