import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

if (!supabaseUrl || !supabaseAnonKey) {
  console.error('Missing Supabase environment variables');
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
});

// Database types
export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: 'admin' | 'property_manager' | 'tenant';
  phone?: string;
  company_name?: string;
  created_at: string;
  updated_at: string;
}

export interface Building {
  id: string;
  name: string;
  address: string;
  city: string;
  state: string;
  zip_code: string;
  total_square_footage: number;
  property_manager_id?: string;
  monthly_cam_total: number;
  created_at: string;
  updated_at: string;
}

export interface Unit {
  id: string;
  building_id: string;
  unit_number: string;
  floor?: number;
  square_footage: number;
  is_available: boolean;
  created_at: string;
  updated_at: string;
}

export interface Lease {
  id: string;
  unit_id: string;
  tenant_id: string;
  lease_type: 'nnn' | 'gross' | 'modified_gross';
  start_date: string;
  end_date: string;
  base_rent: number;
  security_deposit: number;
  cam_percentage?: number;
  has_escalation: boolean;
  escalation_type?: 'fixed_amount' | 'percentage' | 'cpi_index';
  escalation_value?: number;
  escalation_frequency_months?: number;
  next_escalation_date?: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Invoice {
  id: string;
  lease_id: string;
  tenant_id: string;
  invoice_number: string;
  billing_period_start: string;
  billing_period_end: string;
  due_date: string;
  base_rent_amount: number;
  cam_amount: number;
  other_charges: number;
  total_amount: number;
  amount_paid: number;
  status: 'draft' | 'open' | 'past_due' | 'paid' | 'cancelled';
  notes?: string;
  created_at: string;
  updated_at: string;
}

export interface Transaction {
  id: string;
  invoice_id: string;
  tenant_id: string;
  transaction_type: 'payment' | 'refund' | 'adjustment' | 'writeoff';
  amount: number;
  external_transaction_id?: string;
  payment_method?: string;
  notes?: string;
  processed_by?: string;
  created_at: string;
}
