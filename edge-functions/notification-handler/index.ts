// ============================================================================
// NOTIFICATION HANDLER - Edge Function
// ============================================================================
// Purpose: Send email notifications for invoice events
// Trigger: Supabase webhook on invoice status changes
// ============================================================================

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.38.4';

// ============================================================================
// TYPES
// ============================================================================

interface InvoiceNotification {
  invoice_id: string;
  invoice_number: string;
  tenant_id: string;
  tenant_email: string;
  tenant_name: string;
  total_amount: number;
  due_date: string;
  status: string;
  days_overdue?: number;
}

interface EmailPayload {
  to: string;
  subject: string;
  html: string;
  from?: string;
}

// ============================================================================
// CONFIGURATION
// ============================================================================

const EMAIL_PROVIDER = Deno.env.get('EMAIL_PROVIDER') || 'resend'; // 'resend' or 'sendgrid'
const FROM_EMAIL = Deno.env.get('FROM_EMAIL') || 'billing@yourcompany.com';
const FROM_NAME = Deno.env.get('FROM_NAME') || 'Property Management';

// ============================================================================
// MAIN HANDLER
// ============================================================================

serve(async (req: Request) => {
  try {
    // Verify request is from Supabase webhook
    const authHeader = req.headers.get('Authorization');
    const webhookSecret = Deno.env.get('SUPABASE_WEBHOOK_SECRET');
    
    if (!authHeader || authHeader !== `Bearer ${webhookSecret}`) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Parse webhook payload
    const payload = await req.json();
    const { type, table, record, old_record } = payload;

    // Only process invoice updates
    if (table !== 'invoices' || type !== 'UPDATE') {
      return new Response(
        JSON.stringify({ message: 'Event ignored' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Initialize Supabase client
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Determine notification type based on status change
    const oldStatus = old_record?.status;
    const newStatus = record.status;

    let notificationSent = false;

    // Invoice became past due
    if (oldStatus === 'open' && newStatus === 'past_due') {
      await sendPastDueNotification(supabase, record);
      notificationSent = true;
    }

    // Invoice was paid
    if (newStatus === 'paid' && oldStatus !== 'paid') {
      await sendPaymentConfirmation(supabase, record);
      notificationSent = true;
    }

    // New invoice created (status changed from draft to open)
    if (oldStatus === 'draft' && newStatus === 'open') {
      await sendNewInvoiceNotification(supabase, record);
      notificationSent = true;
    }

    return new Response(
      JSON.stringify({ 
        success: true, 
        notification_sent: notificationSent,
        invoice_id: record.id,
        status_change: `${oldStatus} -> ${newStatus}`
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('Notification handler error:', error);
    return new Response(
      JSON.stringify({ 
        error: 'Notification failed', 
        details: error.message 
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
});

// ============================================================================
// NOTIFICATION FUNCTIONS
// ============================================================================

/**
 * Send past due notification
 */
async function sendPastDueNotification(supabase: any, invoice: any): Promise<void> {
  const notification = await getInvoiceNotificationData(supabase, invoice);
  
  const daysOverdue = Math.floor(
    (new Date().getTime() - new Date(notification.due_date).getTime()) / 
    (1000 * 60 * 60 * 24)
  );

  const emailPayload: EmailPayload = {
    to: notification.tenant_email,
    subject: `PAST DUE: Invoice ${notification.invoice_number}`,
    html: generatePastDueEmail(notification, daysOverdue),
  };

  await sendEmail(emailPayload);
  console.log(`Past due notification sent for invoice ${notification.invoice_number}`);
}

/**
 * Send payment confirmation
 */
async function sendPaymentConfirmation(supabase: any, invoice: any): Promise<void> {
  const notification = await getInvoiceNotificationData(supabase, invoice);

  const emailPayload: EmailPayload = {
    to: notification.tenant_email,
    subject: `Payment Received: Invoice ${notification.invoice_number}`,
    html: generatePaymentConfirmationEmail(notification),
  };

  await sendEmail(emailPayload);
  console.log(`Payment confirmation sent for invoice ${notification.invoice_number}`);
}

/**
 * Send new invoice notification
 */
async function sendNewInvoiceNotification(supabase: any, invoice: any): Promise<void> {
  const notification = await getInvoiceNotificationData(supabase, invoice);

  const emailPayload: EmailPayload = {
    to: notification.tenant_email,
    subject: `New Invoice: ${notification.invoice_number}`,
    html: generateNewInvoiceEmail(notification),
  };

  await sendEmail(emailPayload);
  console.log(`New invoice notification sent for invoice ${notification.invoice_number}`);
}

// ============================================================================
// DATA RETRIEVAL
// ============================================================================

/**
 * Get invoice notification data with tenant info
 */
async function getInvoiceNotificationData(
  supabase: any,
  invoice: any
): Promise<InvoiceNotification> {
  // Get tenant profile
  const { data: tenant, error } = await supabase
    .from('profiles')
    .select('email, full_name')
    .eq('id', invoice.tenant_id)
    .single();

  if (error || !tenant) {
    throw new Error(`Failed to get tenant data: ${error?.message}`);
  }

  return {
    invoice_id: invoice.id,
    invoice_number: invoice.invoice_number,
    tenant_id: invoice.tenant_id,
    tenant_email: tenant.email,
    tenant_name: tenant.full_name,
    total_amount: parseFloat(invoice.total_amount),
    due_date: invoice.due_date,
    status: invoice.status,
  };
}

// ============================================================================
// EMAIL TEMPLATES
// ============================================================================

/**
 * Generate past due email HTML
 */
function generatePastDueEmail(notification: InvoiceNotification, daysOverdue: number): string {
  return `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
        .container { max-width: 600px; margin: 0 auto; padding: 20px; }
        .header { background-color: #dc3545; color: white; padding: 20px; text-align: center; }
        .content { padding: 20px; background-color: #f8f9fa; }
        .invoice-details { background-color: white; padding: 15px; margin: 20px 0; border-left: 4px solid #dc3545; }
        .amount { font-size: 24px; font-weight: bold; color: #dc3545; }
        .button { display: inline-block; padding: 12px 24px; background-color: #dc3545; color: white; text-decoration: none; border-radius: 4px; margin: 20px 0; }
        .footer { text-align: center; padding: 20px; color: #666; font-size: 12px; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>⚠️ PAYMENT OVERDUE</h1>
        </div>
        <div class="content">
          <p>Dear ${notification.tenant_name},</p>
          
          <p>This is an urgent notice that your invoice is now <strong>${daysOverdue} days overdue</strong>.</p>
          
          <div class="invoice-details">
            <p><strong>Invoice Number:</strong> ${notification.invoice_number}</p>
            <p><strong>Due Date:</strong> ${new Date(notification.due_date).toLocaleDateString()}</p>
            <p><strong>Amount Due:</strong> <span class="amount">$${notification.total_amount.toFixed(2)}</span></p>
            <p><strong>Days Overdue:</strong> ${daysOverdue}</p>
          </div>
          
          <p>Please submit payment immediately to avoid late fees and potential legal action.</p>
          
          <a href="https://yourcompany.com/pay/${notification.invoice_id}" class="button">Pay Now</a>
          
          <p>If you have already made payment, please disregard this notice.</p>
          
          <p>For questions, please contact our billing department.</p>
        </div>
        <div class="footer">
          <p>${FROM_NAME}<br>
          ${FROM_EMAIL}</p>
        </div>
      </div>
    </body>
    </html>
  `;
}

/**
 * Generate payment confirmation email HTML
 */
function generatePaymentConfirmationEmail(notification: InvoiceNotification): string {
  return `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
        .container { max-width: 600px; margin: 0 auto; padding: 20px; }
        .header { background-color: #28a745; color: white; padding: 20px; text-align: center; }
        .content { padding: 20px; background-color: #f8f9fa; }
        .invoice-details { background-color: white; padding: 15px; margin: 20px 0; border-left: 4px solid #28a745; }
        .amount { font-size: 24px; font-weight: bold; color: #28a745; }
        .footer { text-align: center; padding: 20px; color: #666; font-size: 12px; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>✓ Payment Received</h1>
        </div>
        <div class="content">
          <p>Dear ${notification.tenant_name},</p>
          
          <p>Thank you! We have received your payment.</p>
          
          <div class="invoice-details">
            <p><strong>Invoice Number:</strong> ${notification.invoice_number}</p>
            <p><strong>Amount Paid:</strong> <span class="amount">$${notification.total_amount.toFixed(2)}</span></p>
            <p><strong>Payment Date:</strong> ${new Date().toLocaleDateString()}</p>
            <p><strong>Status:</strong> PAID</p>
          </div>
          
          <p>Your account is now current. A receipt has been recorded in your account.</p>
          
          <p>Thank you for your prompt payment!</p>
        </div>
        <div class="footer">
          <p>${FROM_NAME}<br>
          ${FROM_EMAIL}</p>
        </div>
      </div>
    </body>
    </html>
  `;
}

/**
 * Generate new invoice email HTML
 */
function generateNewInvoiceEmail(notification: InvoiceNotification): string {
  return `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
        .container { max-width: 600px; margin: 0 auto; padding: 20px; }
        .header { background-color: #007bff; color: white; padding: 20px; text-align: center; }
        .content { padding: 20px; background-color: #f8f9fa; }
        .invoice-details { background-color: white; padding: 15px; margin: 20px 0; border-left: 4px solid #007bff; }
        .amount { font-size: 24px; font-weight: bold; color: #007bff; }
        .button { display: inline-block; padding: 12px 24px; background-color: #007bff; color: white; text-decoration: none; border-radius: 4px; margin: 20px 0; }
        .footer { text-align: center; padding: 20px; color: #666; font-size: 12px; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>New Invoice Available</h1>
        </div>
        <div class="content">
          <p>Dear ${notification.tenant_name},</p>
          
          <p>Your monthly invoice is now available.</p>
          
          <div class="invoice-details">
            <p><strong>Invoice Number:</strong> ${notification.invoice_number}</p>
            <p><strong>Due Date:</strong> ${new Date(notification.due_date).toLocaleDateString()}</p>
            <p><strong>Amount Due:</strong> <span class="amount">$${notification.total_amount.toFixed(2)}</span></p>
          </div>
          
          <p>Please submit payment by the due date to avoid late fees.</p>
          
          <a href="https://yourcompany.com/pay/${notification.invoice_id}" class="button">View & Pay Invoice</a>
          
          <p>Thank you for your business!</p>
        </div>
        <div class="footer">
          <p>${FROM_NAME}<br>
          ${FROM_EMAIL}</p>
        </div>
      </div>
    </body>
    </html>
  `;
}

// ============================================================================
// EMAIL SENDING
// ============================================================================

/**
 * Send email via configured provider
 */
async function sendEmail(payload: EmailPayload): Promise<void> {
  switch (EMAIL_PROVIDER) {
    case 'resend':
      await sendViaResend(payload);
      break;
    case 'sendgrid':
      await sendViaSendGrid(payload);
      break;
    default:
      throw new Error(`Unsupported email provider: ${EMAIL_PROVIDER}`);
  }
}

/**
 * Send email via Resend
 */
async function sendViaResend(payload: EmailPayload): Promise<void> {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  if (!apiKey) {
    throw new Error('RESEND_API_KEY not configured');
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: `${FROM_NAME} <${FROM_EMAIL}>`,
      to: payload.to,
      subject: payload.subject,
      html: payload.html,
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Resend API error: ${error}`);
  }
}

/**
 * Send email via SendGrid
 */
async function sendViaSendGrid(payload: EmailPayload): Promise<void> {
  const apiKey = Deno.env.get('SENDGRID_API_KEY');
  if (!apiKey) {
    throw new Error('SENDGRID_API_KEY not configured');
  }

  const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      personalizations: [{
        to: [{ email: payload.to }],
      }],
      from: {
        email: FROM_EMAIL,
        name: FROM_NAME,
      },
      subject: payload.subject,
      content: [{
        type: 'text/html',
        value: payload.html,
      }],
    }),
  });

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`SendGrid API error: ${error}`);
  }
}

// ============================================================================
// NOTES
// ============================================================================

/*
DEPLOYMENT INSTRUCTIONS:

1. Deploy this Edge Function:
   supabase functions deploy notification-handler

2. Set up Supabase Database Webhook:
   - Go to Database > Webhooks
   - Create webhook for 'invoices' table
   - Events: UPDATE
   - URL: https://your-project.supabase.co/functions/v1/notification-handler
   - Add Authorization header: Bearer YOUR_WEBHOOK_SECRET

3. Set environment variables:
   - SUPABASE_URL
   - SUPABASE_SERVICE_ROLE_KEY
   - SUPABASE_WEBHOOK_SECRET
   - EMAIL_PROVIDER (resend or sendgrid)
   - RESEND_API_KEY or SENDGRID_API_KEY
   - FROM_EMAIL
   - FROM_NAME

4. Test notifications:
   - Update an invoice status manually
   - Check Edge Function logs

ARCHITECTURAL CONSIDERATIONS:

1. Webhook vs Trigger:
   - Using Supabase webhook for flexibility
   - Alternative: PostgreSQL NOTIFY/LISTEN
   - Trade-off: Slight delay vs real-time

2. Email Provider Abstraction:
   - Support multiple providers (Resend, SendGrid)
   - Easy to add more providers
   - Configuration-driven selection

3. Template Management:
   - Inline HTML templates for simplicity
   - Alternative: External template service
   - Trade-off: Maintainability vs complexity
*/
