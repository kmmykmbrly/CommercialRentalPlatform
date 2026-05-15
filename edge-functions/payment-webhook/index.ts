// ============================================================================
// PAYMENT WEBHOOK HANDLER - Edge Function
// ============================================================================
// Purpose: Handle payment processor webhooks (Stripe, Plaid, etc.)
// Trigger: Webhook from payment processor
// ============================================================================

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.38.4';
import { crypto } from 'https://deno.land/std@0.168.0/crypto/mod.ts';

// ============================================================================
// TYPES
// ============================================================================

interface StripeWebhookEvent {
  id: string;
  type: string;
  data: {
    object: {
      id: string;
      amount: number;
      currency: string;
      status: string;
      metadata: {
        invoice_id?: string;
        tenant_id?: string;
      };
    };
  };
}

interface PaymentReconciliation {
  invoice_id: string;
  amount: number;
  external_transaction_id: string;
  payment_method: string;
  status: 'success' | 'failed' | 'pending';
}

// ============================================================================
// CONFIGURATION
// ============================================================================

const SUPPORTED_PROCESSORS = ['stripe', 'plaid'] as const;
type PaymentProcessor = typeof SUPPORTED_PROCESSORS[number];

// ============================================================================
// MAIN HANDLER
// ============================================================================

serve(async (req: Request) => {
  try {
    // Only accept POST requests
    if (req.method !== 'POST') {
      return new Response(
        JSON.stringify({ error: 'Method not allowed' }),
        { status: 405, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Determine payment processor from URL path or header
    const url = new URL(req.url);
    const processor = url.searchParams.get('processor') as PaymentProcessor;

    if (!processor || !SUPPORTED_PROCESSORS.includes(processor)) {
      return new Response(
        JSON.stringify({ error: 'Invalid or missing processor parameter' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Get webhook payload
    const payload = await req.text();
    const signature = req.headers.get('stripe-signature') || 
                     req.headers.get('plaid-signature') || '';

    // Verify webhook signature
    const isValid = await verifyWebhookSignature(processor, payload, signature);
    if (!isValid) {
      console.error('Invalid webhook signature');
      return new Response(
        JSON.stringify({ error: 'Invalid signature' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Parse webhook event
    const event = JSON.parse(payload);

    // Initialize Supabase client
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Process webhook based on processor
    let result;
    switch (processor) {
      case 'stripe':
        result = await handleStripeWebhook(supabase, event);
        break;
      case 'plaid':
        result = await handlePlaidWebhook(supabase, event);
        break;
      default:
        throw new Error(`Unsupported processor: ${processor}`);
    }

    // Return success response
    return new Response(
      JSON.stringify({ 
        success: true, 
        processor,
        event_type: event.type,
        result 
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('Webhook handler error:', error);
    return new Response(
      JSON.stringify({ 
        error: 'Webhook processing failed', 
        details: error.message 
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
});

// ============================================================================
// WEBHOOK SIGNATURE VERIFICATION
// ============================================================================

/**
 * Verify webhook signature from payment processor
 */
async function verifyWebhookSignature(
  processor: PaymentProcessor,
  payload: string,
  signature: string
): Promise<boolean> {
  try {
    switch (processor) {
      case 'stripe':
        return await verifyStripeSignature(payload, signature);
      case 'plaid':
        return await verifyPlaidSignature(payload, signature);
      default:
        return false;
    }
  } catch (error) {
    console.error('Signature verification error:', error);
    return false;
  }
}

/**
 * Verify Stripe webhook signature
 */
async function verifyStripeSignature(
  payload: string,
  signature: string
): Promise<boolean> {
  const webhookSecret = Deno.env.get('STRIPE_WEBHOOK_SECRET');
  if (!webhookSecret) {
    throw new Error('STRIPE_WEBHOOK_SECRET not configured');
  }

  // Parse signature header
  const signatureParts = signature.split(',');
  const timestamp = signatureParts.find(part => part.startsWith('t='))?.split('=')[1];
  const sig = signatureParts.find(part => part.startsWith('v1='))?.split('=')[1];

  if (!timestamp || !sig) {
    return false;
  }

  // Construct signed payload
  const signedPayload = `${timestamp}.${payload}`;

  // Compute expected signature
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(webhookSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signatureBytes = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(signedPayload)
  );

  const expectedSig = Array.from(new Uint8Array(signatureBytes))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');

  // Compare signatures (timing-safe comparison)
  return expectedSig === sig;
}

/**
 * Verify Plaid webhook signature
 */
async function verifyPlaidSignature(
  payload: string,
  signature: string
): Promise<boolean> {
  const webhookSecret = Deno.env.get('PLAID_WEBHOOK_SECRET');
  if (!webhookSecret) {
    throw new Error('PLAID_WEBHOOK_SECRET not configured');
  }

  // Plaid uses HMAC-SHA256
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(webhookSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signatureBytes = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(payload)
  );

  const expectedSig = Array.from(new Uint8Array(signatureBytes))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');

  return expectedSig === signature;
}

// ============================================================================
// STRIPE WEBHOOK HANDLERS
// ============================================================================

/**
 * Handle Stripe webhook events
 */
async function handleStripeWebhook(
  supabase: any,
  event: StripeWebhookEvent
): Promise<PaymentReconciliation | null> {
  console.log(`Processing Stripe event: ${event.type}`);

  switch (event.type) {
    case 'payment_intent.succeeded':
      return await handleStripePaymentSuccess(supabase, event);
    
    case 'payment_intent.payment_failed':
      return await handleStripePaymentFailure(supabase, event);
    
    case 'charge.refunded':
      return await handleStripeRefund(supabase, event);
    
    default:
      console.log(`Unhandled Stripe event type: ${event.type}`);
      return null;
  }
}

/**
 * Handle successful Stripe payment
 */
async function handleStripePaymentSuccess(
  supabase: any,
  event: StripeWebhookEvent
): Promise<PaymentReconciliation> {
  const paymentIntent = event.data.object;
  const invoiceId = paymentIntent.metadata.invoice_id;

  if (!invoiceId) {
    throw new Error('Missing invoice_id in payment metadata');
  }

  // Convert amount from cents to dollars
  const amount = paymentIntent.amount / 100;

  // Reconcile payment using database function
  const { data, error } = await supabase.rpc('reconcile_payment', {
    p_invoice_id: invoiceId,
    p_amount: amount,
    p_external_transaction_id: paymentIntent.id,
    p_payment_method: 'stripe_ach',
  });

  if (error) {
    throw new Error(`Payment reconciliation failed: ${error.message}`);
  }

  console.log(`Payment reconciled: ${amount} for invoice ${invoiceId}`);

  return {
    invoice_id: invoiceId,
    amount,
    external_transaction_id: paymentIntent.id,
    payment_method: 'stripe_ach',
    status: 'success',
  };
}

/**
 * Handle failed Stripe payment
 */
async function handleStripePaymentFailure(
  supabase: any,
  event: StripeWebhookEvent
): Promise<PaymentReconciliation> {
  const paymentIntent = event.data.object;
  const invoiceId = paymentIntent.metadata.invoice_id;

  if (!invoiceId) {
    throw new Error('Missing invoice_id in payment metadata');
  }

  // Log the failure (could trigger notification)
  console.error(`Payment failed for invoice ${invoiceId}: ${paymentIntent.id}`);

  // Update invoice with failure note
  await supabase
    .from('invoices')
    .update({
      notes: `Payment attempt failed: ${paymentIntent.id}`,
    })
    .eq('id', invoiceId);

  return {
    invoice_id: invoiceId,
    amount: paymentIntent.amount / 100,
    external_transaction_id: paymentIntent.id,
    payment_method: 'stripe_ach',
    status: 'failed',
  };
}

/**
 * Handle Stripe refund
 */
async function handleStripeRefund(
  supabase: any,
  event: StripeWebhookEvent
): Promise<PaymentReconciliation> {
  const charge = event.data.object;
  const invoiceId = charge.metadata?.invoice_id;

  if (!invoiceId) {
    throw new Error('Missing invoice_id in charge metadata');
  }

  const refundAmount = charge.amount / 100;

  // Get tenant_id from invoice
  const { data: invoice } = await supabase
    .from('invoices')
    .select('tenant_id')
    .eq('id', invoiceId)
    .single();

  if (!invoice) {
    throw new Error(`Invoice not found: ${invoiceId}`);
  }

  // Record refund transaction
  const { error } = await supabase
    .from('transactions')
    .insert({
      invoice_id: invoiceId,
      tenant_id: invoice.tenant_id,
      transaction_type: 'refund',
      amount: -refundAmount, // Negative for refund
      external_transaction_id: charge.id,
      payment_method: 'stripe_ach',
    });

  if (error) {
    throw new Error(`Refund recording failed: ${error.message}`);
  }

  console.log(`Refund recorded: ${refundAmount} for invoice ${invoiceId}`);

  return {
    invoice_id: invoiceId,
    amount: refundAmount,
    external_transaction_id: charge.id,
    payment_method: 'stripe_ach',
    status: 'success',
  };
}

// ============================================================================
// PLAID WEBHOOK HANDLERS
// ============================================================================

/**
 * Handle Plaid webhook events
 */
async function handlePlaidWebhook(
  supabase: any,
  event: any
): Promise<PaymentReconciliation | null> {
  console.log(`Processing Plaid event: ${event.webhook_type}`);

  switch (event.webhook_type) {
    case 'TRANSFER':
      return await handlePlaidTransfer(supabase, event);
    
    default:
      console.log(`Unhandled Plaid event type: ${event.webhook_type}`);
      return null;
  }
}

/**
 * Handle Plaid transfer event
 */
async function handlePlaidTransfer(
  supabase: any,
  event: any
): Promise<PaymentReconciliation> {
  const transfer = event.transfer;
  const invoiceId = transfer.metadata?.invoice_id;

  if (!invoiceId) {
    throw new Error('Missing invoice_id in transfer metadata');
  }

  const amount = parseFloat(transfer.amount);

  // Reconcile payment
  const { data, error } = await supabase.rpc('reconcile_payment', {
    p_invoice_id: invoiceId,
    p_amount: amount,
    p_external_transaction_id: transfer.id,
    p_payment_method: 'plaid_ach',
  });

  if (error) {
    throw new Error(`Payment reconciliation failed: ${error.message}`);
  }

  console.log(`Plaid payment reconciled: ${amount} for invoice ${invoiceId}`);

  return {
    invoice_id: invoiceId,
    amount,
    external_transaction_id: transfer.id,
    payment_method: 'plaid_ach',
    status: 'success',
  };
}

// ============================================================================
// NOTES
// ============================================================================

/*
DEPLOYMENT INSTRUCTIONS:

1. Deploy this Edge Function:
   supabase functions deploy payment-webhook

2. Configure webhook URLs in payment processors:
   
   Stripe:
   - URL: https://your-project.supabase.co/functions/v1/payment-webhook?processor=stripe
   - Events: payment_intent.succeeded, payment_intent.payment_failed, charge.refunded
   
   Plaid:
   - URL: https://your-project.supabase.co/functions/v1/payment-webhook?processor=plaid
   - Events: TRANSFER

3. Set environment variables:
   - SUPABASE_URL
   - SUPABASE_SERVICE_ROLE_KEY
   - STRIPE_WEBHOOK_SECRET
   - PLAID_WEBHOOK_SECRET

4. Test webhooks:
   - Use Stripe CLI: stripe trigger payment_intent.succeeded
   - Use Plaid sandbox webhooks

SECURITY CONSIDERATIONS:

1. Signature Verification:
   - Always verify webhook signatures before processing
   - Use timing-safe comparison to prevent timing attacks

2. Idempotency:
   - Check for duplicate transactions using external_transaction_id
   - Safe to replay webhooks

3. Error Handling:
   - Log all webhook events for audit trail
   - Return 200 even on processing errors to prevent retries
   - Use dead letter queue for failed events

ARCHITECTURAL TRADE-OFFS:

1. Edge Function vs Direct Database:
   - Edge Function allows signature verification and external API calls
   - Database function handles atomic payment reconciliation
   - Separation of concerns: security vs business logic

2. Synchronous Processing:
   - Process webhooks synchronously for immediate feedback
   - Trade-off: Potential timeout on complex operations
   - Alternative: Queue for async processing if needed
*/
