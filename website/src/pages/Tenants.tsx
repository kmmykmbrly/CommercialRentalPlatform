import { useEffect, useState } from 'react';
import { supabase, Profile } from '../lib/supabase';
import { Users, Mail, Phone, Building2 } from 'lucide-react';

export default function Tenants() {
  const [tenants, setTenants] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadTenants();
  }, []);

  async function loadTenants() {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('role', 'tenant')
        .order('full_name');

      if (error) throw error;
      setTenants(data || []);
    } catch (error) {
      console.error('Error loading tenants:', error);
    } finally {
      setLoading(false);
    }
  }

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
        <h1 className="text-2xl font-bold text-gray-900">Tenants</h1>
        <p className="mt-1 text-sm text-gray-500">Manage tenant information</p>
      </div>

      {/* Tenants Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {tenants.length === 0 ? (
          <div className="col-span-full card text-center py-12">
            <Users className="h-12 w-12 text-gray-400 mx-auto mb-4" />
            <p className="text-gray-500">No tenants found</p>
          </div>
        ) : (
          tenants.map((tenant) => (
            <div key={tenant.id} className="card hover:shadow-md transition-shadow">
              <div className="flex items-start justify-between mb-4">
                <div className="bg-primary-100 p-3 rounded-full">
                  <Users className="h-6 w-6 text-primary-600" />
                </div>
              </div>

              <h3 className="text-lg font-semibold text-gray-900 mb-1">
                {tenant.full_name}
              </h3>

              {tenant.company_name && (
                <div className="flex items-center text-sm text-gray-500 mb-3">
                  <Building2 className="h-4 w-4 mr-1" />
                  <span>{tenant.company_name}</span>
                </div>
              )}

              <div className="space-y-2 pt-4 border-t border-gray-200">
                <div className="flex items-center text-sm text-gray-600">
                  <Mail className="h-4 w-4 mr-2 text-gray-400" />
                  <a href={`mailto:${tenant.email}`} className="hover:text-primary-600">
                    {tenant.email}
                  </a>
                </div>

                {tenant.phone && (
                  <div className="flex items-center text-sm text-gray-600">
                    <Phone className="h-4 w-4 mr-2 text-gray-400" />
                    <a href={`tel:${tenant.phone}`} className="hover:text-primary-600">
                      {tenant.phone}
                    </a>
                  </div>
                )}
              </div>

              <div className="mt-4 pt-4 border-t border-gray-200">
                <button className="w-full btn-secondary text-sm">View Details</button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
