import { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { supabase, Invoice, Building } from '../lib/supabase';
import {
  DollarSign,
  TrendingUp,
  AlertCircle,
  CheckCircle,
  Building2,
  Users,
} from 'lucide-react';
import { format } from 'date-fns';

interface DashboardStats {
  totalRevenue: number;
  outstandingBalance: number;
  overdueInvoices: number;
  activeLeases: number;
  totalBuildings?: number;
  totalTenants?: number;
}

export default function Dashboard() {
  const { profile } = useAuth();
  const [stats, setStats] = useState<DashboardStats>({
    totalRevenue: 0,
    outstandingBalance: 0,
    overdueInvoices: 0,
    activeLeases: 0,
  });
  const [recentInvoices, setRecentInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadDashboardData();
  }, [profile]);

  async function loadDashboardData() {
    try {
      setLoading(true);

      // Load invoices based on role
      const { data: invoices } = await supabase
        .from('invoices')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(5);

      setRecentInvoices(invoices || []);

      // Calculate stats
      const { data: allInvoices } = await supabase
        .from('invoices')
        .select('total_amount, amount_paid, status');

      if (allInvoices) {
        const totalRevenue = allInvoices
          .filter((inv) => inv.status === 'paid')
          .reduce((sum, inv) => sum + Number(inv.amount_paid), 0);

        const outstandingBalance = allInvoices
          .filter((inv) => inv.status === 'open' || inv.status === 'past_due')
          .reduce((sum, inv) => sum + (Number(inv.total_amount) - Number(inv.amount_paid)), 0);

        const overdueInvoices = allInvoices.filter((inv) => inv.status === 'past_due').length;

        setStats((prev) => ({
          ...prev,
          totalRevenue,
          outstandingBalance,
          overdueInvoices,
        }));
      }

      // Load active leases count
      const { count: leasesCount } = await supabase
        .from('leases')
        .select('*', { count: 'exact', head: true })
        .eq('is_active', true);

      setStats((prev) => ({ ...prev, activeLeases: leasesCount || 0 }));

      // Admin/Manager specific stats
      if (profile?.role === 'admin' || profile?.role === 'property_manager') {
        const { count: buildingsCount } = await supabase
          .from('buildings')
          .select('*', { count: 'exact', head: true });

        const { count: tenantsCount } = await supabase
          .from('profiles')
          .select('*', { count: 'exact', head: true })
          .eq('role', 'tenant');

        setStats((prev) => ({
          ...prev,
          totalBuildings: buildingsCount || 0,
          totalTenants: tenantsCount || 0,
        }));
      }
    } catch (error) {
      console.error('Error loading dashboard data:', error);
    } finally {
      setLoading(false);
    }
  }

  const getStatusBadge = (status: string) => {
    const badges = {
      paid: 'badge badge-success',
      open: 'badge badge-info',
      past_due: 'badge badge-danger',
      draft: 'badge badge-warning',
      cancelled: 'badge',
    };
    return badges[status as keyof typeof badges] || 'badge';
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600"></div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Dashboard</h1>
        <p className="mt-1 text-sm text-gray-500">
          Welcome back, {profile?.full_name}
        </p>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card">
          <div className="flex items-center">
            <div className="flex-shrink-0">
              <div className="bg-green-100 rounded-lg p-3">
                <DollarSign className="h-6 w-6 text-green-600" />
              </div>
            </div>
            <div className="ml-5 w-0 flex-1">
              <dl>
                <dt className="text-sm font-medium text-gray-500 truncate">Total Revenue</dt>
                <dd className="text-2xl font-bold text-gray-900">
                  ${stats.totalRevenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </dd>
              </dl>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="flex items-center">
            <div className="flex-shrink-0">
              <div className="bg-yellow-100 rounded-lg p-3">
                <TrendingUp className="h-6 w-6 text-yellow-600" />
              </div>
            </div>
            <div className="ml-5 w-0 flex-1">
              <dl>
                <dt className="text-sm font-medium text-gray-500 truncate">Outstanding</dt>
                <dd className="text-2xl font-bold text-gray-900">
                  ${stats.outstandingBalance.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </dd>
              </dl>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="flex items-center">
            <div className="flex-shrink-0">
              <div className="bg-red-100 rounded-lg p-3">
                <AlertCircle className="h-6 w-6 text-red-600" />
              </div>
            </div>
            <div className="ml-5 w-0 flex-1">
              <dl>
                <dt className="text-sm font-medium text-gray-500 truncate">Overdue Invoices</dt>
                <dd className="text-2xl font-bold text-gray-900">{stats.overdueInvoices}</dd>
              </dl>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="flex items-center">
            <div className="flex-shrink-0">
              <div className="bg-blue-100 rounded-lg p-3">
                <CheckCircle className="h-6 w-6 text-blue-600" />
              </div>
            </div>
            <div className="ml-5 w-0 flex-1">
              <dl>
                <dt className="text-sm font-medium text-gray-500 truncate">Active Leases</dt>
                <dd className="text-2xl font-bold text-gray-900">{stats.activeLeases}</dd>
              </dl>
            </div>
          </div>
        </div>

        {/* Admin/Manager specific stats */}
        {(profile?.role === 'admin' || profile?.role === 'property_manager') && (
          <>
            <div className="card">
              <div className="flex items-center">
                <div className="flex-shrink-0">
                  <div className="bg-purple-100 rounded-lg p-3">
                    <Building2 className="h-6 w-6 text-purple-600" />
                  </div>
                </div>
                <div className="ml-5 w-0 flex-1">
                  <dl>
                    <dt className="text-sm font-medium text-gray-500 truncate">Total Buildings</dt>
                    <dd className="text-2xl font-bold text-gray-900">{stats.totalBuildings}</dd>
                  </dl>
                </div>
              </div>
            </div>

            <div className="card">
              <div className="flex items-center">
                <div className="flex-shrink-0">
                  <div className="bg-indigo-100 rounded-lg p-3">
                    <Users className="h-6 w-6 text-indigo-600" />
                  </div>
                </div>
                <div className="ml-5 w-0 flex-1">
                  <dl>
                    <dt className="text-sm font-medium text-gray-500 truncate">Total Tenants</dt>
                    <dd className="text-2xl font-bold text-gray-900">{stats.totalTenants}</dd>
                  </dl>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Recent Invoices */}
      <div className="card">
        <h2 className="text-lg font-semibold text-gray-900 mb-4">Recent Invoices</h2>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200">
            <thead>
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                  Invoice #
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                  Due Date
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                  Amount
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                  Status
                </th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {recentInvoices.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-6 py-4 text-center text-sm text-gray-500">
                    No invoices found
                  </td>
                </tr>
              ) : (
                recentInvoices.map((invoice) => (
                  <tr key={invoice.id} className="hover:bg-gray-50">
                    <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">
                      {invoice.invoice_number}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                      {format(new Date(invoice.due_date), 'MMM dd, yyyy')}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                      ${Number(invoice.total_amount).toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <span className={getStatusBadge(invoice.status)}>
                        {invoice.status.replace('_', ' ').toUpperCase()}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
