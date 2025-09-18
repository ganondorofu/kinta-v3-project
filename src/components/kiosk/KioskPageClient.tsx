"use client";

import dynamic from 'next/dynamic';
import { Database } from '@/lib/types';

const KioskClient = dynamic(() => import('@/components/kiosk/KioskClient'), { ssr: false });

type Announcement = Database['public']['Tables']['announcements']['Row'] | null;
type Team = Database['public']['Tables']['teams']['Row'];

interface KioskPageClientProps {
  initialAnnouncement: Announcement;
  teams: Team[];
}

export default function KioskPageClient({ initialAnnouncement, teams }: KioskPageClientProps) {
  return (
    <div className="h-screen w-screen bg-gray-900 text-white flex items-center justify-center">
      <KioskClient initialAnnouncement={initialAnnouncement} teams={teams} />
    </div>
  );
}
