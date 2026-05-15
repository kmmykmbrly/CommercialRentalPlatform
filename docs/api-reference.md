# API Reference Guide

## Overview

This document provides a comprehensive reference for all database functions, Edge Functions, and API endpoints in the Commercial Building Rental Platform.

---

## Table of Contents

1. [Database Functions](#database-functions)
2. [Edge Functions](#edge-functions)
3. [Supabase Client Usage](#supabase-client-usage)
4. [Common Workflows](#common-workflows)

---

## Database Functions

### Financial Calculations

#### `calculate_prorated_rent()`

Calculate pro-rated rent for partial month occupancy.

**Signature:**
```sql
calculate_prorated_rent(
    p_base_rent NUMERIC(15, 2),
    p_billing_start DATE,
    p_billing_end DATE,
    p_lease_start DATE,
    p_lease_end DATE
) RETURNS NUMERIC(15, 2)
```

**Parameters:**
- `p_base_rent`: Monthly base rent amount
- `p_billing_start`: Start of billing period
- `p_billing_end`: End of billing period
- `p_lease_start`: Lease start date
- `p_lease_end`: Lease end date

**Returns:** Pro-rated rent amount

**Example:**
```sql
-- Lease starts on 15th, calculate partial month
SELECT calculate_prorated_rent(
    2000.00,              -- $2000/month base rent
    '2024-01-01',         -- Billing period: Jan 1-31
    '2024-01-31',
    '2024-01-15',         -- Lease starts Jan 15
    '2025-01-14'
);
-- Returns: 1096.77 (17 days / 31 days * $2000)
```

---

#### `calculate_cam_charge()`

Calculate CAM (Common Area Maintenance) charge for a tenant.

**Signature:**
```sql
calculate_cam_charge(
    p_lease_id UUID,
    p_billing_start DATE,
    p_billing_end DATE
) RETURNS NUMERIC(15, 2)
```

**Parameters:**
- `p_lease_id`: Lease UUID
- `p_billing_start`: Start of billing period
- `p_billing_end`: End of billing period

**Returns:** CAM charge amount

**Example:**
```sql
-- Calculate CAM for January
SELECT calculate_cam_charge(
    'lease-uuid-here',
    '2024-01-01',
    '2024-01-31'
);
-- Returns: 450.00 (if building CAM is $10,000 and tenant has 4.5% share)
```

---

#### `calculate_escalated_rent()`

Calculate new rent after applying escalation clause.

**Signature:**
```sql
calculate_escalated_rent(
    p_current_rent NUMERIC(15, 2),
    p_escalation_type escalation_type,
    p_escalation_value NUMERIC(10, 4)
) RETURNS NUMERIC(15, 2)
```

**Parameters:**
- `p_current_rent`: Current monthly rent
- `p_escalation_type`: `'fixed_amount'`, `'percentage'`, or `'cpi_index'`
- `p_escalation_value`: Amount or percentage (e.g., 0.03 for 3%)

**Returns:** New rent amount

**Example:**
```sql
-- Apply 3% annual increase
SELECT calculate_escalated_rent(
    2000.00,              -- Current rent
    'percentage',         -- Escalation type
    0.03                  -- 3% increase
);
-- Returns: 2060.00
```

---

### Lease Management

#### `get_leases_for_billing()`

Get all active leases that need billing for a given period.

**Signature:**
```sql
get_leases_for_billing(
    p_billing_start DATE,
    p_billing_end DATE
) RETURNS TABLE(...)
```

**Returns:**
```sql
TABLE(
    lease_id UUID,
    tenant_id UUID,
    unit_id UUID,
    building_id UUID,
    base_rent NUMERIC(15, 2),
    cam_percentage NUMERIC(5, 4),
    lease_start DATE,
    lease_end DATE
)
```

**Example:**
```sql
-- Get all leases to bill for January 2024
SELECT * FROM get_leases_for_billing(
    '2024-01-01',
    '2024-01-31'
);
```

---

#### `apply_lease_escalations()`

Apply escalations to all eligible leases.

**Signature:**
```sql
apply_lease_escalations() RETURNS TABLE(lease_id UUID, old_rent NUMERIC, new_rent NUMERIC)
```

**Returns:** List of leases with escalations applied

**Example:**
```sql
-- Apply all pending escalations
SELECT * FROM apply_lease_escalations();
```

---

### Invoice Management

#### `check_duplicate_invoice()`

Check if an invoice already exists for a lease and billing period.

**Signature:**
```sql
check_duplicate_invoice(
    p_lease_id UUID,
    p_billing_start DATE,
    p_billing_end DATE
) RETURNS BOOLEAN
```

**Returns:** `TRUE` if invoice exists, `FALSE` otherwise

**Example:**
```sql
-- Check before creating invoice
SELECT check_duplicate_invoice(
    'lease-uuid-here',
    '2024-01-01',
    '2024-01-31'
);
```

---

#### `mark_overdue_invoices()`

Mark all open invoices past their due date as past_due.

**Signature:**
```sql
mark_overdue_invoices() RETURNS TABLE(invoice_id UUID, tenant_id UUID, days_overdue INTEGER)
```

**Returns:** List of invoices marked as overdue

**Example:**
```sql
-- Run daily to mark overdue invoices
SELECT * FROM mark_overdue_invoices();
```

---

### Payment & Transactions

#### `reconcile_payment()`

Reconcile a payment from external processor.

**Signature:**
```sql
reconcile_payment(
    p_invoice_id UUID,
    p_amount NUMERIC(15, 2),
    p_external_transaction_id TEXT,
    p_payment_method TEXT,
    p_processed_by UUID DEFAULT NULL
) RETURNS UUID
```

**Parameters:**
- `p_invoice_id`: Invoice UUID
- `p_amount`: Payment amount
- `p_external_transaction_id`: External payment ID (Stripe, Plaid)
- `p_payment_method`: `'ach'`, `'credit_card'`, `'check'`, `'wire'`
- `p_processed_by`: User who processed payment (optional)

**Returns:** Transaction UUID

**Example:**
```sql
-- Record a payment from Stripe
SELECT reconcile_payment(
    'invoice-uuid-here',
    1500.00,
    'pi_stripe_payment_id',
    'stripe_ach',
    NULL  -- Automated payment
);
```

---

#### `get_tenant_balance()`

Calculate total outstanding balance for a tenant.

**Signature:**
```sql
get_tenant_balance(p_tenant_id UUID) RETURNS NUMERIC(15, 2)
```

**Returns:** Total outstanding balance

**Example:**
```sql
-- Get tenant's current balance
SELECT get_tenant_balance('tenant-uuid-here');
-- Returns: 3450.00
```

---

#### `get_tenant_payment_history()`

Get payment history for a tenant.

**Signature:**
```sql
get_tenant_payment_history(
    p_tenant_id UUID,
    p_limit INTEGER DEFAULT 10
) RETURNS TABLE(...)
```

**Returns:**
```sql
TABLE(
    transaction_id UUID,
    invoice_number TEXT,
    amount NUMERIC(15, 2),
    payment_method TEXT,
    transaction_date TIMESTAMPTZ
)
```

**Example:**
```sql
-- Get last 5 payments
SELECT * FROM get_tenant_payment_history(
    'tenant-uuid-here',
    5
);
```

---

### Reporting

#### `get_building_revenue_summary()`

Get revenue summary for a building.

**Signature:**
```sql
get_building_revenue_summary(
    p_building_id UUID,
    p_start_date DATE,
    p_end_date DATE
) RETURNS TABLE(...)
```

**Returns:**
```sql
TABLE(
    total_billed NUMERIC(15, 2),
    total_collected NUMERIC(15, 2),
    total_outstanding NUMERIC(15, 2),
    collection_rate NUMERIC(5, 2)
)
```

**Example:**
```sql
-- Get Q1 2024 revenue summary
SELECT * FROM get_building_revenue_summary(
    'building-uuid-here',
    '2024-01-01',
    '2024-03-31'
);
-- Returns:
-- total_billed: 150000.00
-- total_collected: 142500.00
-- total_outstanding: 7500.00
-- collection_rate: 95.00
```

---

## Edge Functions

### Billing Engine

**Endpoint:** `POST /functions/v1/billing-engine`

**Description:** Automated monthly billing for all active leases.

**Authentication:** Service role key (CRON job)

**Request:**
```bash
curl -X POST https://your-project.supabase.co/functions/v1/billing-engine \
  -H "Authorization: Bearer YOUR_SERVICE_ROLE_KEY"
```

**Response:**
```json
{
  "success": true,
  "billing_period": {
    "start": "2024-01-01",
    "end": "2024-01-31",
    "dueDate": "2024-01-15"
  },
  "escalations_applied": 5,
  "leases_processed": 150,
  "invoices_created": 148,
  "invoices_skipped": 2,
  "overdue_invoices": 12,
  "errors": []
}
```

**Error Response:**
```json
{
  "error": "Billing engine failed",
  "details": "Database connection timeout"
}
```

---

### Payment Webhook

**Endpoint:** `POST /functions/v1/payment-webhook?processor={stripe|plaid}`

**Description:** Handle payment processor webhooks.

**Authentication:** Webhook signature verification

**Stripe Request:**
```bash
curl -X POST https://your-project.supabase.co/functions/v1/payment-webhook?processor=stripe \
  -H "stripe-signature: t=1234567890,v1=signature_here" \
  -d @webhook_payload.json
```

**Plaid Request:**
```bash
curl -X POST https://your-project.supabase.co/functions/v1/payment-webhook?processor=plaid \
  -H "plaid-signature: signature_here" \
  -d @webhook_payload.json
```

**Response:**
```json
{
  "success": true,
  "processor": "stripe",
  "event_type": "payment_intent.succeeded",
  "result": {
    "invoice_id": "invoice-uuid-here",
    "amount": 1500.00,
    "external_transaction_id": "pi_stripe_id",
    "payment_method": "stripe_ach",
    "status": "success"
  }
}
```

**Error Response:**
```json
{
  "error": "Invalid signature"
}
```

---

### Notification Handler

**Endpoint:** `POST /functions/v1/notification-handler`

**Description:** Send email notifications for invoice events.

**Authentication:** Webhook secret

**Request:**
```bash
curl -X POST https://your-project.supabase.co/functions/v1/notification-handler \
  -H "Authorization: Bearer YOUR_WEBHOOK_SECRET" \
  -H "Content-Type: application/json" \
  -d '{
    "type": "UPDATE",
    "table": "invoices",
    "record": {
      "id": "invoice-uuid",
      "status": "past_due",
      "invoice_number": "INV-202401-0001",
      "tenant_id": "tenant-uuid",
      "total_amount": 1500.00,
      "due_date": "2024-01-15"
    },
    "old_record": {
      "status": "open"
    }
  }'
```

**Response:**
```json
{
  "success": true,
  "notification_sent": true,
  "invoice_id": "invoice-uuid",
  "status_change": "open -> past_due"
}
```

---

## Supabase Client Usage

### JavaScript/TypeScript Examples

#### Initialize Client

```typescript
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(
  'https://your-project.supabase.co',
  'your-anon-key'
);
```

---

#### Authentication

```typescript
// Sign in
const { data, error } = await supabase.auth.signInWithPassword({
  email: 'tenant@example.com',
  password: 'password123',
});

// Get current user
const { data: { user } } = await supabase.auth.getUser();

// Sign out
await supabase.auth.signOut();
```

---

#### Query Invoices (Tenant)

```typescript
// Get all invoices for current tenant (RLS automatically filters)
const { data: invoices, error } = await supabase
  .from('invoices')
  .select(`
    *,
    leases (
      units (
        unit_number,
        buildings (
          name,
          address
        )
      )
    )
  `)
  .order('billing_period_start', { ascending: false });
```

---

#### Query Invoices (Property Manager)

```typescript
// Get all invoices for buildings I manage (RLS automatically filters)
const { data: invoices, error } = await supabase
  .from('invoices')
  .select(`
    *,
    leases (
      tenant:profiles!tenant_id (
        full_name,
        email
      ),
      units (
        unit_number,
        buildings (
          name
        )
      )
    )
  `)
  .eq('status', 'past_due')
  .order('due_date', { ascending: true });
```

---

#### Call Database Function

```typescript
// Get tenant balance
const { data: balance, error } = await supabase
  .rpc('get_tenant_balance', {
    p_tenant_id: 'tenant-uuid-here'
  });

console.log(`Outstanding balance: $${balance}`);
```

---

#### Get Payment History

```typescript
// Get last 10 payments
const { data: payments, error } = await supabase
  .rpc('get_tenant_payment_history', {
    p_tenant_id: 'tenant-uuid-here',
    p_limit: 10
  });

payments.forEach(payment => {
  console.log(`${payment.transaction_date}: $${payment.amount} - ${payment.invoice_number}`);
});
```

---

#### Upload Lease Document

```typescript
// Upload PDF to Supabase Storage
const file = document.getElementById('file-input').files[0];

const { data: uploadData, error: uploadError } = await supabase.storage
  .from('lease-documents')
  .upload(`leases/${leaseId}/${file.name}`, file);

if (!uploadError) {
  // Record in database
  const { data, error } = await supabase
    .from('lease_documents')
    .insert({
      lease_id: leaseId,
      document_type: 'lease_agreement',
      file_name: file.name,
      storage_path: uploadData.path,
      file_size_bytes: file.size,
    });
}
```

---

#### Real-time Subscription

```typescript
// Subscribe to invoice updates
const subscription = supabase
  .channel('invoice-changes')
  .on(
    'postgres_changes',
    {
      event: 'UPDATE',
      schema: 'public',
      table: 'invoices',
      filter: `tenant_id=eq.${userId}`,
    },
    (payload) => {
      console.log('Invoice updated:', payload.new);
      // Update UI
    }
  )
  .subscribe();

// Unsubscribe when done
subscription.unsubscribe();
```

---

## Common Workflows

### 1. Create New Lease

```typescript
async function createLease(leaseData) {
  // 1. Create lease
  const { data: lease, error: leaseError } = await supabase
    .from('leases')
    .insert({
      unit_id: leaseData.unitId,
      tenant_id: leaseData.tenantId,
      lease_type: 'nnn',
      start_date: leaseData.startDate,
      end_date: leaseData.endDate,
      base_rent: leaseData.baseRent,
      cam_percentage: leaseData.camPercentage,
      security_deposit: leaseData.securityDeposit,
      has_escalation: true,
      escalation_type: 'percentage',
      escalation_value: 0.03,
      escalation_frequency_months: 12,
      next_escalation_date: new Date(
        new Date(leaseData.startDate).setFullYear(
          new Date(leaseData.startDate).getFullYear() + 1
        )
      ),
    })
    .select()
    .single();

  if (leaseError) throw leaseError;

  // 2. Upload lease agreement PDF
  const { data: uploadData, error: uploadError } = await supabase.storage
    .from('lease-documents')
    .upload(`leases/${lease.id}/agreement.pdf`, leaseData.pdfFile);

  if (uploadError) throw uploadError;

  // 3. Record document
  await supabase.from('lease_documents').insert({
    lease_id: lease.id,
    document_type: 'lease_agreement',
    file_name: 'agreement.pdf',
    storage_path: uploadData.path,
    file_size_bytes: leaseData.pdfFile.size,
  });

  return lease;
}
```

---

### 2. Process Manual Payment

```typescript
async function processManualPayment(invoiceId, amount, paymentMethod, checkNumber) {
  // Get invoice details
  const { data: invoice } = await supabase
    .from('invoices')
    .select('tenant_id')
    .eq('id', invoiceId)
    .single();

  // Record transaction
  const { data: transaction, error } = await supabase
    .from('transactions')
    .insert({
      invoice_id: invoiceId,
      tenant_id: invoice.tenant_id,
      transaction_type: 'payment',
      amount: amount,
      payment_method: paymentMethod,
      external_transaction_id: checkNumber,
      notes: `Manual payment - Check #${checkNumber}`,
    })
    .select()
    .single();

  if (error) throw error;

  // Trigger will automatically update invoice amount_paid and status
  return transaction;
}
```

---

### 3. Generate Ad-Hoc Invoice

```typescript
async function generateAdHocInvoice(leaseId, description, amount) {
  const { data: lease } = await supabase
    .from('leases')
    .select('tenant_id')
    .eq('id', leaseId)
    .single();

  const { data: invoice, error } = await supabase
    .from('invoices')
    .insert({
      lease_id: leaseId,
      tenant_id: lease.tenant_id,
      billing_period_start: new Date(),
      billing_period_end: new Date(),
      due_date: new Date(Date.now() + 15 * 24 * 60 * 60 * 1000), // 15 days
      base_rent_amount: 0,
      cam_amount: 0,
      other_charges: amount,
      total_amount: amount,
      status: 'open',
      notes: description,
    })
    .select()
    .single();

  if (error) throw error;
  return invoice;
}
```

---

### 4. Get Building Dashboard Data

```typescript
async function getBuildingDashboard(buildingId) {
  // Get building info
  const { data: building } = await supabase
    .from('buildings')
    .select('*')
    .eq('id', buildingId)
    .single();

  // Get units with occupancy
  const { data: units } = await supabase
    .from('units')
    .select(`
      *,
      leases!inner (
        tenant:profiles!tenant_id (
          full_name,
          email
        )
      )
    `)
    .eq('building_id', buildingId);

  // Get revenue summary
  const { data: revenue } = await supabase
    .rpc('get_building_revenue_summary', {
      p_building_id: buildingId,
      p_start_date: new Date(new Date().getFullYear(), 0, 1), // Year start
      p_end_date: new Date(),
    });

  // Get overdue invoices
  const { data: overdueInvoices } = await supabase
    .from('invoices')
    .select(`
      *,
      leases!inner (
        units!inner (
          building_id
        ),
        tenant:profiles!tenant_id (
          full_name
        )
      )
    `)
    .eq('leases.units.building_id', buildingId)
    .eq('status', 'past_due')
    .order('due_date', { ascending: true });

  return {
    building,
    units,
    revenue: revenue[0],
    overdueInvoices,
  };
}
```

---

## Error Handling

### Common Error Codes

| Code | Description | Solution |
|------|-------------|----------|
| `PGRST116` | Row not found | Check UUID is correct |
| `23505` | Unique constraint violation | Record already exists |
| `23503` | Foreign key violation | Referenced record doesn't exist |
| `42501` | Insufficient privilege | Check RLS policies |
| `P0001` | Raised exception | Check trigger/function logic |

### Example Error Handling

```typescript
try {
  const { data, error } = await supabase
    .from('invoices')
    .insert(invoiceData);

  if (error) {
    if (error.code === '23505') {
      console.error('Invoice already exists');
    } else if (error.code === '42501') {
      console.error('Permission denied');
    } else {
      console.error('Database error:', error.message);
    }
    throw error;
  }

  return data;
} catch (err) {
  console.error('Unexpected error:', err);
  throw err;
}
```

---

## Rate Limits & Best Practices

### Supabase Limits

- **Database connections:** 60 concurrent (Pro plan)
- **Edge Function timeout:** 10 minutes
- **Storage upload:** 50MB per file
- **API requests:** 500 requests/second (Pro plan)

### Best Practices

1. **Use connection pooling:**
   ```typescript
   const supabase = createClient(url, key, {
     db: { schema: 'public' },
     auth: { persistSession: true },
   });
   ```

2. **Batch operations:**
   ```typescript
   // Instead of multiple inserts
   await supabase.from('transactions').insert(transactionsArray);
   ```

3. **Use select() to limit columns:**
   ```typescript
   // Only fetch needed columns
   await supabase
     .from('invoices')
     .select('id, invoice_number, total_amount');
   ```

4. **Leverage RLS:**
   ```typescript
   // No need to filter by tenant_id - RLS handles it
   await supabase.from('invoices').select('*');
   ```

---

## Testing

### Test Database Functions

```sql
-- Test pro-rata calculation
SELECT calculate_prorated_rent(2000.00, '2024-01-01', '2024-01-31', '2024-01-15', '2025-01-14');

-- Test CAM calculation
SELECT calculate_cam_charge('lease-uuid', '2024-01-01', '2024-01-31');

-- Test payment reconciliation
SELECT reconcile_payment('invoice-uuid', 1500.00, 'test-txn-123', 'test', NULL);
```

### Test Edge Functions Locally

```bash
# Start local Supabase
supabase start

# Test billing engine
supabase functions serve billing-engine

# Call function
curl -X POST http://localhost:54321/functions/v1/billing-engine \
  -H "Authorization: Bearer eyJhbGc..."
```

---

This API reference provides all the tools needed to build applications on top of the Commercial Building Rental Platform. For more details, see the [Architecture Guide](./architecture.md).
