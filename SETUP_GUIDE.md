# Complete Setup Guide

This guide will walk you through setting up the entire Commercial Building Rental Platform from scratch.

## Prerequisites

- Node.js 18+ and npm
- PostgreSQL client (psql)
- Supabase account
- Git

## Step 1: Supabase Project Setup

### 1.1 Create Supabase Project

1. Go to [supabase.com](https://supabase.com)
2. Click "New Project"
3. Fill in project details:
   - Name: `commercial-rental-platform`
   - Database Password: (save this securely)
   - Region: Choose closest to your users
4. Wait for project to be created (~2 minutes)

### 1.2 Get Project Credentials

1. Go to Project Settings → API
2. Copy these values:
   - **Project URL**: `https://xxxxx.supabase.co`
   - **Anon/Public Key**: `eyJhbGc...`
   - **Service Role Key**: `eyJhbGc...` (keep this secret!)

## Step 2: Database Setup

### 2.1 Run Database Migrations

Connect to your Supabase database and run the SQL files in order:

**Option A: Using Supabase SQL Editor (Recommended)**

1. Go to SQL Editor in Supabase Dashboard
2. Create a new query
3. Copy and paste contents of `database/schema.sql`
4. Click "Run"
5. Repeat for:
   - `database/rls-policies.sql`
   - `database/triggers.sql`
   - `database/functions.sql`

**Option B: Using psql Command Line**

```bash
# Get database connection string from Supabase Dashboard
# Settings → Database → Connection String → URI

psql "postgresql://postgres:[YOUR-PASSWORD]@db.xxxxx.supabase.co:5432/postgres" \
  -f database/schema.sql

psql "postgresql://postgres:[YOUR-PASSWORD]@db.xxxxx.supabase.co:5432/postgres" \
  -f database/rls-policies.sql

psql "postgresql://postgres:[YOUR-PASSWORD]@db.xxxxx.supabase.co:5432/postgres" \
  -f database/triggers.sql

psql "postgresql://postgres:[YOUR-PASSWORD]@db.xxxxx.supabase.co:5432/postgres" \
  -f database/functions.sql
```

### 2.2 Verify Database Setup

Run this query in SQL Editor to verify tables were created:

```sql
SELECT table_name 
FROM information_schema.tables 
WHERE table_schema = 'public' 
ORDER BY table_name;
```

You should see: `audit_log`, `buildings`, `invoices`, `lease_documents`, `leases`, `profiles`, `transactions`, `units`

## Step 3: Create Demo Users

### 3.1 Create Users in Supabase Auth

1. Go to Authentication → Users
2. Click "Add User"
3. Create three users:

**Admin User**
- Email: `admin@example.com`
- Password: `admin123`
- Auto Confirm: Yes

**Property Manager User**
- Email: `manager@example.com`
- Password: `manager123`
- Auto Confirm: Yes

**Tenant User**
- Email: `tenant@example.com`
- Password: `tenant123`
- Auto Confirm: Yes

### 3.2 Set User Roles

Run this SQL in SQL Editor:

```sql
-- Update admin role
UPDATE profiles 
SET role = 'admin', full_name = 'Admin User'
WHERE email = 'admin@example.com';

-- Update property manager role
UPDATE profiles 
SET role = 'property_manager', full_name = 'Property Manager'
WHERE email = 'manager@example.com';

-- Update tenant role
UPDATE profiles 
SET role = 'tenant', full_name = 'Tenant User'
WHERE email = 'tenant@example.com';
```

## Step 4: Add Sample Data (Optional)

### 4.1 Create Sample Building

```sql
INSERT INTO buildings (name, address, city, state, zip_code, total_square_footage, monthly_cam_total)
VALUES ('Downtown Plaza', '123 Main Street', 'San Francisco', 'CA', '94102', 50000, 10000);
```

### 4.2 Create Sample Unit

```sql
INSERT INTO units (building_id, unit_number, floor, square_footage, is_available)
SELECT id, '101', 1, 2500, false
FROM buildings WHERE name = 'Downtown Plaza';
```

### 4.3 Create Sample Lease

```sql
INSERT INTO leases (
  unit_id, 
  tenant_id, 
  lease_type, 
  start_date, 
  end_date, 
  base_rent, 
  cam_percentage,
  is_active
)
SELECT 
  u.id,
  p.id,
  'nnn',
  '2024-01-01',
  '2025-12-31',
  2000.00,
  0.05,
  true
FROM units u
CROSS JOIN profiles p
WHERE u.unit_number = '101' 
  AND p.email = 'tenant@example.com';
```

## Step 5: Edge Functions Setup

### 5.1 Install Supabase CLI

```bash
npm install -g supabase
```

### 5.2 Login to Supabase

```bash
supabase login
```

### 5.3 Link to Your Project

```bash
supabase link --project-ref your-project-ref
```

### 5.4 Deploy Edge Functions

```bash
# Deploy billing engine
supabase functions deploy billing-engine

# Deploy payment webhook
supabase functions deploy payment-webhook

# Deploy notification handler
supabase functions deploy notification-handler
```

### 5.5 Set Edge Function Secrets

```bash
supabase secrets set SUPABASE_URL=https://xxxxx.supabase.co
supabase secrets set SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_xxx
supabase secrets set RESEND_API_KEY=re_xxx
supabase secrets set FROM_EMAIL=billing@yourcompany.com
supabase secrets set FROM_NAME="Property Management"
```

## Step 6: Configure CRON Jobs

### 6.1 Enable pg_cron Extension

Run in SQL Editor:

```sql
CREATE EXTENSION IF NOT EXISTS pg_cron;
```

### 6.2 Schedule Monthly Billing

```sql
SELECT cron.schedule(
  'monthly-billing',
  '0 0 1 * *',  -- Run at midnight on the 1st of every month
  $$
  SELECT net.http_post(
    url := 'https://your-project.supabase.co/functions/v1/billing-engine',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key')
    )
  );
  $$
);
```

### 6.3 Schedule Daily Overdue Check

```sql
SELECT cron.schedule(
  'daily-overdue-check',
  '0 9 * * *',  -- Run at 9 AM every day
  $$
  SELECT mark_overdue_invoices();
  $$
);
```

## Step 7: Configure Webhooks

### 7.1 Supabase Database Webhook

1. Go to Database → Webhooks
2. Click "Create a new hook"
3. Configure:
   - Name: `invoice-notifications`
   - Table: `invoices`
   - Events: `UPDATE`
   - Type: `HTTP Request`
   - Method: `POST`
   - URL: `https://your-project.supabase.co/functions/v1/notification-handler`
   - HTTP Headers:
     ```
     Authorization: Bearer YOUR_WEBHOOK_SECRET
     Content-Type: application/json
     ```

### 7.2 Stripe Webhook (if using Stripe)

1. Go to Stripe Dashboard → Developers → Webhooks
2. Click "Add endpoint"
3. Configure:
   - Endpoint URL: `https://your-project.supabase.co/functions/v1/payment-webhook?processor=stripe`
   - Events to send:
     - `payment_intent.succeeded`
     - `payment_intent.payment_failed`
     - `charge.refunded`
4. Copy the webhook signing secret
5. Add to Edge Function secrets:
   ```bash
   supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_xxx
   ```

## Step 8: Frontend Setup

### 8.1 Install Dependencies

```bash
cd website
npm install
```

### 8.2 Configure Environment Variables

```bash
cp .env.example .env
```

Edit `.env`:

```env
VITE_SUPABASE_URL=https://xxxxx.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key-here
```

### 8.3 Start Development Server

```bash
npm run dev
```

The application will open at `http://localhost:3000`

### 8.4 Test Login

Try logging in with demo credentials:
- Email: `admin@example.com`
- Password: `admin123`

## Step 9: Production Deployment

### 9.1 Build Frontend

```bash
cd website
npm run build
```

### 9.2 Deploy to Vercel (Recommended)

1. Push code to GitHub
2. Go to [vercel.com](https://vercel.com)
3. Click "Import Project"
4. Select your repository
5. Configure:
   - Framework Preset: Vite
   - Root Directory: `website`
   - Build Command: `npm run build`
   - Output Directory: `dist`
6. Add environment variables:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
7. Click "Deploy"

### 9.3 Alternative: Deploy to Netlify

1. Build the project: `npm run build`
2. Go to [netlify.com](https://netlify.com)
3. Drag and drop the `dist` folder
4. Add environment variables in Site Settings

## Step 10: Verify Everything Works

### 10.1 Test Checklist

- [ ] Can log in as admin, manager, and tenant
- [ ] Dashboard shows correct data for each role
- [ ] Can view buildings (admin/manager only)
- [ ] Can view leases
- [ ] Can view invoices
- [ ] Can view payment history
- [ ] Profile page loads and can be updated
- [ ] RLS policies work (tenants can't see other tenants' data)

### 10.2 Test Billing Engine

Manually trigger the billing engine:

```bash
curl -X POST https://your-project.supabase.co/functions/v1/billing-engine \
  -H "Authorization: Bearer YOUR_SERVICE_ROLE_KEY"
```

Check that invoices were created in the database.

### 10.3 Test Payment Webhook

Use Stripe CLI to test webhooks:

```bash
stripe trigger payment_intent.succeeded
```

Check that the transaction was recorded in the database.

## Troubleshooting

### Database Connection Issues

- Verify database password is correct
- Check that your IP is allowed in Supabase settings
- Ensure SSL mode is enabled

### Edge Functions Not Working

- Check function logs in Supabase Dashboard
- Verify all secrets are set correctly
- Ensure service role key has proper permissions

### Frontend Not Loading Data

- Check browser console for errors
- Verify Supabase URL and anon key are correct
- Ensure RLS policies are properly configured
- Check that user is authenticated

### CRON Jobs Not Running

- Verify pg_cron extension is enabled
- Check cron job status:
  ```sql
  SELECT * FROM cron.job;
  ```
- View cron job logs:
  ```sql
  SELECT * FROM cron.job_run_details ORDER BY start_time DESC LIMIT 10;
  ```

### Webhooks Not Firing

- Check webhook logs in Supabase Dashboard
- Verify webhook URL is correct
- Ensure authorization header is set
- Test webhook manually with curl

## Security Checklist

Before going to production:

- [ ] Change all demo passwords
- [ ] Rotate service role key
- [ ] Enable 2FA for Supabase account
- [ ] Set up database backups
- [ ] Configure rate limiting
- [ ] Enable HTTPS only
- [ ] Review RLS policies
- [ ] Set up monitoring and alerts
- [ ] Document admin procedures
- [ ] Create backup admin account

## Next Steps

1. **Customize branding**: Update colors, logo, and company name
2. **Add more features**: Implement additional functionality as needed
3. **Set up monitoring**: Use Supabase logs and external monitoring tools
4. **Create documentation**: Document your specific workflows and procedures
5. **Train users**: Provide training for admins, managers, and tenants

## Support

If you encounter issues:

1. Check the troubleshooting section above
2. Review Supabase logs
3. Check browser console for errors
4. Verify all configuration steps were completed
5. Consult the architecture and API documentation

## Maintenance

### Regular Tasks

**Daily:**
- Monitor overdue invoices
- Check payment reconciliation
- Review error logs

**Weekly:**
- Review audit logs
- Check system performance
- Verify backups are working

**Monthly:**
- Verify billing run completed successfully
- Review financial reports
- Update dependencies

**Quarterly:**
- Security audit
- Performance optimization
- User feedback review

---

Congratulations! Your Commercial Building Rental Platform is now set up and ready to use. 🎉
