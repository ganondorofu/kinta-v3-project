import KioskClient from '@/components/kiosk/KioskClient';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { Database } from '@/lib/types';

export const dynamic = 'force-dynamic';

type Announcement = Database['public']['Tables']['announcements']['Row'];

async function getInitialData() {
  const supabase = await createSupabaseServerClient();
  const { data: announcement, error } = await supabase
    .from('announcements')
    .select('*')
    .eq('is_current', true)
    .limit(1)
    .single();

  if (error && error.code !== 'PGRST116') { // PGRST116: no rows found
    console.error('Error fetching announcement:', error);
    return { announcement: null, teams: [] };
  }
  
  const { data: teams, error: teamsError } = await supabase.from('teams').select('*');

  if(teamsError){
    console.error('Error fetching teams:', teamsError);
  }

  return { announcement, teams: teams || [] };
}

export default async function KioskPage() {
  const { announcement, teams } = await getInitialData();

  return (
    <div className="h-screen w-screen bg-gray-900 text-white flex items-center justify-center">
      <KioskClient initialAnnouncement={announcement} teams={teams} />
    </div>
  );
}
