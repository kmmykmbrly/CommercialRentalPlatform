import { useEffect, useState } from 'react';
import { supabase, Building } from '../lib/supabase';
import { Building2, MapPin, Plus } from 'lucide-react';

export default function Buildings() {
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadBuildings();
  }, []);

  async function loadBuildings() {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('buildings')
        .select('*')
        .order('name');

      if (error) throw error;
      setBuildings(data || []);
    } catch (error) {
      console.error('Error loading buildings:', error);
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
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Buildings</h1>
          <p className="mt-1 text-sm text-gray-500">Manage your property portfolio</p>
        </div>
        <button className="btn-primary flex items-center">
          <Plus className="h-5 w-5 mr-2" />
          Add Building
        </button>
      </div>

      {/* Buildings Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {buildings.length === 0 ? (
          <div className="col-span-full card text-center py-12">
            <Building2 className="h-12 w-12 text-gray-400 mx-auto mb-4" />
            <p className="text-gray-500">No buildings found</p>
          </div>
        ) : (
          buildings.map((building) => (
            <div key={building.id} className="card hover:shadow-md transition-shadow cursor-pointer">
              <div className="flex items-start justify-between mb-4">
                <div className="bg-primary-100 p-3 rounded-lg">
                  <Building2 className="h-6 w-6 text-primary-600" />
                </div>
              </div>
              
              <h3 className="text-lg font-semibold text-gray-900 mb-2">{building.name}</h3>
              
              <div className="flex items-start text-sm text-gray-500 mb-4">
                <MapPin className="h-4 w-4 mr-1 mt-0.5 flex-shrink-0" />
                <span>
                  {building.address}, {building.city}, {building.state} {building.zip_code}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-4 pt-4 border-t border-gray-200">
                <div>
                  <p className="text-xs text-gray-500">Total Sq Ft</p>
                  <p className="text-sm font-semibold text-gray-900">
                    {Number(building.total_square_footage).toLocaleString()}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-gray-500">Monthly CAM</p>
                  <p className="text-sm font-semibold text-gray-900">
                    ${Number(building.monthly_cam_total).toLocaleString()}
                  </p>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
