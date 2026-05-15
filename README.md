# Commercial Building Rental Platform - Technical Architecture

## Overview
This is a scalable, secure, and automated backend for a Commercial Building Rental Platform built on Supabase (PostgreSQL), Node.js, and TypeScript.

## Key Features
- Multi-tenant data isolation using Row Level Security (RLS)
- Complex lease logic (NNN, Gross, Escalations)
- Automated billing engine with pro-rata calculations
- Immutable transaction ledger
- Audit logging for compliance
- Webhook-driven payment reconciliation

## Tech Stack
- **Database**: Supabase (PostgreSQL) with RLS
- **Backend Logic**: Node.js Edge Functions
- **Auth**: Supabase Auth with custom claims
- **Storage**: Supabase Storage
- **Notifications**: Resend/SendGrid
- **Payments**: Stripe/Plaid integration

## Project Structure
```
├── database/
│   ├── schema.sql              # Core database schema
│   ├── rls-policies.sql        # Row Level Security policies
│   ├── triggers.sql            # Audit and automation triggers
│   └── functions.sql           # Database functions
├── edge-functions/
│   ├── billing-engine/         # Monthly billing automation
│   ├── payment-webhook/        # Payment processor webhooks
│   └── notification-handler/   # Email notifications
├── website/
│   ├── src/                    # React application source
│   ├── public/                 # Static assets
│   └── package.json            # Frontend dependencies
├── docs/
│   ├── architecture.md         # Architecture decisions
│   └── api-reference.md        # API documentation
└── README.md
```

## Quick Start

### Backend Setup
1. Set up Supabase project
2. Run database migrations in order:
   ```bash
   psql -h your-db-host -U postgres -d postgres -f database/schema.sql
   psql -h your-db-host -U postgres -d postgres -f database/rls-policies.sql
   psql -h your-db-host -U postgres -d postgres -f database/triggers.sql
   psql -h your-db-host -U postgres -d postgres -f database/functions.sql
   ```
3. Deploy Edge Functions
4. Configure webhooks and CRON schedules

### Frontend Setup
1. Navigate to website directory:
   ```bash
   cd website
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Configure environment variables:
   ```bash
   cp .env.example .env
   # Edit .env with your Supabase credentials
   ```
4. Start development server:
   ```bash
   npm run dev
   ```
5. Open http://localhost:3000

### Demo Credentials
- **Admin**: admin@example.com / admin123
- **Property Manager**: manager@example.com / manager123
- **Tenant**: tenant@example.com / tenant123

## Documentation
See individual files for detailed implementation guides.
