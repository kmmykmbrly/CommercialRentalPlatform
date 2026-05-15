// ============================================================================
// BILLING ENGINE - Edge Function
// ============================================================================
// Purpose: Automated monthly billing for all active leases
// Trigger: CRON schedule (1st of each month at 00:00 UTC)
// ============================================================================

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.38.4';

// ============================================================================
// TYPES
// ============================================================================

interface Lease {
  lease_id: string;
  tenant_id: string;
  unit_id: string;
  building_id: string;
  base_rent: number;
  cam_percentage: number | null;
  lease_start: string;
  lease_end: string;
}

interface InvoiceCalculation {
  lease_id: string;
  tenant_id: string;
  base_rent_amount: number;
  cam_amount: number;
  total_amount: number;
  billing_period_start: string;
  billing_period_end: string;
  due_date: string;
}

// ============================================================================
// CONFIGURATION
// ============================================================================

const PAYMENT_TERMS_DAYS = 15; // Invoice due 15 days after billing period start
const BATCH_SIZE = 50; // Process leases in batches to avoid timeouts

// ============================================================================
// MAIN HANDLER
// ============================================================================

serve(async (req: Request) => {
  try {
    // Verify request is from Supabase CRON or authorized source
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'Missing authorization header' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Initialize Supabase client with service role key
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Determine billing period (current month)
    const billingPeriod = getBillingPeriod();
    
    console.log(`Starting billing run for period: ${billingPeriod.start} to ${billingPeriod.end}`);

    // Step 1: Apply any pending lease escalations
    const escalationsApplied = await applyLeaseEscalations(supabase);
    console.log(`Applied ${escalationsApplied.length} lease escalations`);

    // Step 2: Get all active leases for billing
    const leases = await getActiveLeasesForBilling(
      supabase,
      billingPeriod.start,
      billingPeriod.end
    );
    console.log(`Found ${leases.length} active leases to bill`);

    // Step 3: Process leases in batches
    const results = await processLeasesInBatches(
      supabase,
      leases,
      billingPeriod
    );

    // Step 4: Mark overdue invoices
    const overdueInvoices = await markOverdueInvoices(supabase);
    console.log(`Marked ${overdueInvoices.length} invoices as overdue`);

    // Return summary
    return new Response(
      JSON.stringify({
        success: true,
        billing_period: billingPeriod,
        escalations_applied: escalationsApplied.length,
        leases_processed: leases.length,
        invoices_created: results.created,
        invoices_skipped: results.skipped,
        overdue_invoices: overdueInvoices.length,
        errors: results.errors,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('Billing engine error:', error);
    return new Response(
      JSON.stringify({ 
        error: 'Billing engine failed', 
        details: error.message 
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
});

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Get billing period for current month
 */
function getBillingPeriod(): { start: string; end: string; dueDate: string } {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();

  const start = new Date(year, month, 1);
  const end = new Date(year, month + 1, 0); // Last day of month
  const dueDate = new Date(year, month, PAYMENT_TERMS_DAYS);

  return {
    start: start.toISOString().split('T')[0],
    end: end.toISOString().split('T')[0],
    dueDate: dueDate.toISOString().split('T')[0],
  };
}

/**
 * Apply lease escalations that are due
 */
async function applyLeaseEscalations(supabase: any): Promise<any[]> {
  const { data, error } = await supabase.rpc('apply_lease_escalations');

  if (error) {
    console.error('Error applying escalations:', error);
    return [];
  }

  return data || [];
}

/**
 * Get all active leases for billing period
 */
async function getActiveLeasesForBilling(
  supabase: any,
  startDate: string,
  endDate: string
): Promise<Lease[]> {
  const { data, error } = await supabase.rpc('get_leases_for_billing', {
    p_billing_start: startDate,
    p_billing_end: endDate,
  });

  if (error) {
    throw new Error(`Failed to get leases: ${error.message}`);
  }

  return data || [];
}

/**
 * Process leases in batches
 */
async function processLeasesInBatches(
  supabase: any,
  leases: Lease[],
  billingPeriod: { start: string; end: string; dueDate: string }
): Promise<{ created: number; skipped: number; errors: string[] }> {
  let created = 0;
  let skipped = 0;
  const errors: string[] = [];

  // Process in batches
  for (let i = 0; i < leases.length; i += BATCH_SIZE) {
    const batch = leases.slice(i, i + BATCH_SIZE);
    
    const batchResults = await Promise.allSettled(
      batch.map(lease => 
        generateInvoiceForLease(supabase, lease, billingPeriod)
      )
    );

    // Collect results
    batchResults.forEach((result, index) => {
      if (result.status === 'fulfilled') {
        if (result.value.created) {
          created++;
        } else {
          skipped++;
        }
      } else {
        const lease = batch[index];
        const errorMsg = `Lease ${lease.lease_id}: ${result.reason}`;
        console.error(errorMsg);
        errors.push(errorMsg);
      }
    });
  }

  return { created, skipped, errors };
}

/**
 * Generate invoice for a single lease
 */
async function generateInvoiceForLease(
  supabase: any,
  lease: Lease,
  billingPeriod: { start: string; end: string; dueDate: string }
): Promise<{ created: boolean }> {
  // Check if invoice already exists
  const { data: existingInvoice } = await supabase.rpc('check_duplicate_invoice', {
    p_lease_id: lease.lease_id,
    p_billing_start: billingPeriod.start,
    p_billing_end: billingPeriod.end,
  });

  if (existingInvoice) {
    console.log(`Invoice already exists for lease ${lease.lease_id}`);
    return { created: false };
  }

  // Calculate invoice amounts
  const invoice = await calculateInvoiceAmounts(
    supabase,
    lease,
    billingPeriod
  );

  // Insert invoice
  const { data, error } = await supabase
    .from('invoices')
    .insert({
      lease_id: invoice.lease_id,
      tenant_id: invoice.tenant_id,
      billing_period_start: invoice.billing_period_start,
      billing_period_end: invoice.billing_period_end,
      due_date: invoice.due_date,
      base_rent_amount: invoice.base_rent_amount,
      cam_amount: invoice.cam_amount,
      other_charges: 0.00,
      total_amount: invoice.total_amount,
      status: 'open',
    })
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to create invoice: ${error.message}`);
  }

  console.log(`Created invoice ${data.invoice_number} for lease ${lease.lease_id}`);
  return { created: true };
}

/**
 * Calculate invoice amounts with pro-rata logic
 */
async function calculateInvoiceAmounts(
  supabase: any,
  lease: Lease,
  billingPeriod: { start: string; end: string; dueDate: string }
): Promise<InvoiceCalculation> {
  // Calculate pro-rated base rent
  const { data: baseRentData, error: rentError } = await supabase.rpc(
    'calculate_prorated_rent',
    {
      p_base_rent: lease.base_rent,
      p_billing_start: billingPeriod.start,
      p_billing_end: billingPeriod.end,
      p_lease_start: lease.lease_start,
      p_lease_end: lease.lease_end,
    }
  );

  if (rentError) {
    throw new Error(`Failed to calculate base rent: ${rentError.message}`);
  }

  const baseRentAmount = parseFloat(baseRentData) || 0;

  // Calculate CAM charge (for NNN leases)
  const { data: camData, error: camError } = await supabase.rpc(
    'calculate_cam_charge',
    {
      p_lease_id: lease.lease_id,
      p_billing_start: billingPeriod.start,
      p_billing_end: billingPeriod.end,
    }
  );

  if (camError) {
    throw new Error(`Failed to calculate CAM: ${camError.message}`);
  }

  const camAmount = parseFloat(camData) || 0;

  // Calculate total
  const totalAmount = baseRentAmount + camAmount;

  return {
    lease_id: lease.lease_id,
    tenant_id: lease.tenant_id,
    base_rent_amount: baseRentAmount,
    cam_amount: camAmount,
    total_amount: totalAmount,
    billing_period_start: billingPeriod.start,
    billing_period_end: billingPeriod.end,
    due_date: billingPeriod.dueDate,
  };
}

/**
 * Mark overdue invoices
 */
async function markOverdueInvoices(supabase: any): Promise<any[]> {
  const { data, error } = await supabase.rpc('mark_overdue_invoices');

  if (error) {
    console.error('Error marking overdue invoices:', error);
    return [];
  }

  return data || [];
}

// ============================================================================
// NOTES
// ============================================================================

/*
DEPLOYMENT INSTRUCTIONS:

1. Deploy this Edge Function:
   supabase functions deploy billing-engine

2. Set up CRON schedule in Supabase Dashboard:
   - Go to Database > Functions
   - Create a new pg_cron job:
   
   SELECT cron.schedule(
     'monthly-billing',
     '0 0 1 * *',  -- Run at 00:00 on the 1st of every month
     $$
     SELECT net.http_post(
       url := 'https://your-project.supabase.co/functions/v1/billing-engine',
       headers := jsonb_build_object(
         'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key')
       )
     );
     $$
   );

3. Set environment variables in Supabase:
   - SUPABASE_URL
   - SUPABASE_SERVICE_ROLE_KEY

4. Test manually:
   curl -X POST https://your-project.supabase.co/functions/v1/billing-engine \
     -H "Authorization: Bearer YOUR_SERVICE_ROLE_KEY"

ARCHITECTURAL TRADE-OFFS:

1. Edge Function vs Database Function:
   - Chose Edge Function for complex orchestration and external API calls
   - Database functions handle atomic calculations (pro-rata, CAM)
   - This separation provides flexibility and maintainability

2. Batch Processing:
   - Process leases in batches to avoid timeout on large portfolios
   - Trade-off: Slightly longer execution time vs reliability

3. Idempotency:
   - Check for duplicate invoices before creation
   - Safe to re-run if job fails mid-execution

4. Error Handling:
   - Continue processing even if individual leases fail
   - Collect errors for review and manual intervention
*/
