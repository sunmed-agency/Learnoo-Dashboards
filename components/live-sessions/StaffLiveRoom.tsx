'use client';

import dynamic from 'next/dynamic';
import { usePathname, useRouter } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import { useLiveRoom } from '@/src/hooks/useLiveRooms';
import { useLiveJoin } from '@/src/hooks/useLiveJoin';

// The Learnoo live room on LiveKit, loaded only when a session opens.
const LiveKitMeeting = dynamic(() => import('@/components/live/LiveKitMeeting'), { ssr: false });

/** The teacher's (or admin's) side of a live session. */
export default function StaffLiveRoom({ roomId, basePath, onClose }: { roomId: string; basePath: string; onClose: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const { data: liveRoom, isLoading } = useLiveRoom(parseInt(roomId));
  const join = useLiveJoin(roomId, !!liveRoom);

  const close = () => {
    onClose();
    if (pathname === `${basePath}/${roomId}/room`) router.push(basePath);
  };

  if (join.status === 'ready') {
    return <div className="h-full w-full"><LiveKitMeeting roomId={roomId} initial={join.data} onExit={close} /></div>;
  }

  if (!isLoading && !liveRoom) {
    return (
      <div dir="rtl" className="flex h-full flex-col items-center justify-center gap-4 bg-slate-900 p-6 text-center text-white">
        <p>الجلسة غير متاحة</p>
        <button type="button" className="rounded-lg bg-white/10 px-4 py-2" onClick={close}>العودة إلى الجلسات</button>
      </div>
    );
  }

  if (join.status === 'refused') {
    return (
      <div dir="rtl" className="flex h-full flex-col items-center justify-center gap-4 bg-slate-900 p-6 text-center text-white">
        <p>{join.error.message}</p>
        <div className="flex gap-2">
          <button type="button" className="rounded-lg bg-blue-600 px-4 py-2 font-bold" onClick={join.retry}>حاول تاني</button>
          <button type="button" className="rounded-lg bg-white/10 px-4 py-2" onClick={close}>رجوع</button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full items-center justify-center bg-[#0F172A]">
      <Loader2 className="h-10 w-10 animate-spin text-[#2563EB]" />
    </div>
  );
}
