'use client';

import { Database } from '@/lib/types';
import dynamic from 'next/dynamic';

const KioskClient = dynamic(() => import('@/components/kiosk/KioskClient'), { ssr: false });

type Announcement = Database['public']['Tables']['announcements']['Row'] | null;
type Team = Database['public']['Tables']['teams']['Row'];

interface KioskContainerProps {
  initialAnnouncement: Announcement;
  teams: Team[];
}

export default function KioskContainer({ initialAnnouncement, teams }: KioskContainerProps) {
  return <KioskClient initialAnnouncement={initialAnnouncement} teams={teams} />;
}
