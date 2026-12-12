"use client";

import React, { useState, useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronLeft, Users, Settings as SettingsIcon, Clock, Video, Loader2, Disc, MessageCircle } from 'lucide-react';
import Link from 'next/link';
import StatCard from '@/components/StatCard';
import { api } from '@/src/lib/api';
import { toast } from 'react-hot-toast';
import { getCourseTitles } from '@/src/lib/student-live-room';
import type { LiveRoom } from '@/src/types';
import { useParams } from 'next/navigation';
import LiveRoomLessonCard from '@/components/live-sessions/LiveRoomLessonCard';

function getSessionStatus(room: LiveRoom): 'LIVE' | 'UPCOMING' | 'ENDED' {
  // ... same as before
  const apiStatus = room.attributes.status;
  if (apiStatus === 'live') return 'LIVE';
  if (apiStatus === 'ended') return 'ENDED';
  if (apiStatus === 'pending') return 'UPCOMING';

  // Fallback to calculation if no API status
  const now = new Date();
  const startTime = new Date(room.attributes.started_at);
  const endTime = room.attributes.ended_at ? new Date(room.attributes.ended_at) : null;

  if (endTime && now >= startTime && now <= endTime) {
    return 'LIVE';
  } else if (now < startTime) {
    return 'UPCOMING';
  } else {
    return 'ENDED';
  }
}

function formatDateTime(dateString: string): string {
  const date = new Date(dateString);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });
}

function getCourseTitle(room: LiveRoom, t: any): string {
  const titles = getCourseTitles(room.attributes);
  if (titles.length > 0) return titles.join('، ');

  // Then check if course is in relationships with included data
  if (room.relationships?.course?.data && room.included) {
    const courseId = room.relationships.course.data.id;
    const course = room.included.find(item => item.id === courseId && item.type === 'courses');
    if (course?.attributes?.title) {
      return String(course.attributes.title);
    }
  }
  if ((room.relationships as any)?.courses?.data && room.included) {
    const courseIds = ((room.relationships as any).courses.data as any[]).map(d => d.id);
    const includedTitles = room.included
      .filter(item => courseIds.includes(item.id) && item.type === 'courses' && item.attributes?.title)
      .map(item => String(item.attributes.title));
    if (includedTitles.length > 0) return includedTitles.join('، ');
  }
  return t('liveSessions.card.noCourse');
}

function getInstructorName(room: LiveRoom, t: any): string {
  // First check if user is in attributes (list endpoint format)
  if (room.attributes.user?.data?.attributes?.full_name) {
    return room.attributes.user.data.attributes.full_name;
  }
  // Then check if user is in relationships with included data
  if (room.relationships?.user?.data && room.included) {
    const userId = room.relationships.user.data.id;
    const user = room.included.find(item => item.id === userId && item.type === 'users');
    if (user?.attributes?.full_name) {
      return String(user.attributes.full_name);
    }
    if (user?.attributes?.first_name || user?.attributes?.last_name) {
      return `${user.attributes.first_name || ''} ${user.attributes.last_name || ''}`.trim();
    }
  }
  return t('liveSessions.card.unknownInstructor');
}

export default function SessionDetailsPage() {
  const t = useTranslations();
  const params = useParams();
  const id = params.id as string;
  const [loading, setLoading] = useState(true);
  const [liveRoom, setLiveRoom] = useState<LiveRoom | null>(null);

  useEffect(() => {
    const fetchLiveRoom = async () => {
      try {
        const response = await api.liveRooms.get(Number(id));
        setLiveRoom(response.data);
      } catch (error) {
        console.error('Error fetching live room:', error);
        toast.error(t('liveSessions.error'));
      } finally {
        setLoading(false);
      }
    };

    fetchLiveRoom();
  }, [id]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="w-8 h-8 animate-spin text-[#2563EB]" />
      </div>
    );
  }

  if (!liveRoom) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <p className="text-[#64748B]">{t('liveSessions.detail.sessionNotFound')}</p>
        <Link href="/live-sessions">
          <button className="px-4 py-2 bg-[#2563EB] text-white rounded-xl text-sm font-bold">
            {t('liveSessions.detail.backToSessions')}
          </button>
        </Link>
      </div>
    );
  }

  const attrs = liveRoom.attributes;
  const status = getSessionStatus(liveRoom);

  return (
    <div className="flex flex-col gap-8 pb-12">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Link href="/live-sessions">
            <button className="p-2 hover:bg-[#F1F5F9] rounded-full transition-colors border border-transparent hover:border-[#E2E8F0]">
              <ChevronLeft className="w-6 h-6 text-[#1E293B]" />
            </button>
          </Link>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-[#1E293B]">{attrs.title}</h1>
              <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wider uppercase ${status === 'LIVE' ? 'bg-[#DCFCE7] text-[#166534]' :
                status === 'UPCOMING' ? 'bg-[#DBEAFE] text-[#2563EB]' :
                  'bg-[#F1F5F9] text-[#64748B]'
                }`}>
                {status === 'LIVE' ? t('liveSessions.status.now') : t(`liveSessions.status.${status.toLowerCase()}`)}
              </span>
            </div>
            <div className="flex items-center gap-4 mt-1 text-[13px] text-[#64748B]">
              <span>{formatDateTime(attrs.started_at)}</span>
            </div>
          </div>
        </div>
        {/* <Link href={`/live-sessions/${id}/settings`}>
          <button className="bg-white border border-[#E2E8F0] text-[#1E293B] px-4 py-2.5 rounded-xl font-bold text-[14px] flex items-center gap-2 hover:bg-[#F8FAFC] transition-all">
            <SettingsIcon className="w-4 h-4" />
            {t('liveSessions.detail.settings')}
          </button>
        </Link> */}
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-2xl">
        <StatCard
          label={t('liveSessions.detail.maxStudents')}
          value={String(attrs.max_students)}
          icon={<Users className="w-6 h-6" />}
          iconColor="text-[#7C3AED]"
        />
        <StatCard
          label={t('liveSessions.detail.maxJoinTime')}
          value={attrs.max_join_time ? `${attrs.max_join_time}m` : t('liveSessions.detail.anytime')}
          icon={<Clock className="w-6 h-6" />}
          iconColor="text-[#EA580C]"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-1 gap-8 max-w-4xl">
        {/* Info and Features */}
        <div className="flex flex-col gap-8">
          {/* Session Info Card */}
          <div className="bg-white border border-[#F1F5F9] rounded-2xl p-8 shadow-sm">
            <h2 className="text-[16px] font-bold text-[#1E293B] mb-6 flex items-center gap-2">
              <Video className="w-5 h-5 text-[#2563EB]" />
              {t('liveSessions.detail.sessionInfo')}
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-y-8">
              <div className="flex flex-col gap-1">
                <span className="text-[12px] font-bold text-[#94A3B8] uppercase">{t('liveSessions.detail.labels.title')}</span>
                <span className="text-[14px] font-bold text-[#1E293B]">{attrs.title}</span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[12px] font-bold text-[#94A3B8] uppercase">{t('liveSessions.detail.labels.course')}</span>
                <span className="text-[14px] font-bold text-[#1E293B]">{getCourseTitle(liveRoom, t)}</span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[12px] font-bold text-[#94A3B8] uppercase">{t('liveSessions.detail.labels.instructor')}</span>
                <span className="text-[14px] font-bold text-[#1E293B]">{getInstructorName(liveRoom, t)}</span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[12px] font-bold text-[#94A3B8] uppercase">{t('liveSessions.detail.labels.description')}</span>
                <span className="text-[14px] font-bold text-[#1E293B]">{attrs.description || '-'}</span>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[12px] font-bold text-[#94A3B8] uppercase">{t('liveSessions.detail.labels.startTime')}</span>
                <span className="text-[14px] font-bold text-[#1E293B]">{formatDateTime(attrs.started_at)}</span>
              </div>
              {attrs.ended_at && (
                <div className="flex flex-col gap-1">
                  <span className="text-[12px] font-bold text-[#94A3B8] uppercase">{t('liveSessions.detail.labels.endTime')}</span>
                  <span className="text-[14px] font-bold text-[#1E293B]">{formatDateTime(attrs.ended_at)}</span>
                </div>
              )}
            </div>
          </div>

          <LiveRoomLessonCard liveRoom={liveRoom} />

          {/* Features Card */}
          {/* <div className="bg-white border border-[#F1F5F9] rounded-2xl p-8 shadow-sm">
            <h2 className="text-[16px] font-bold text-[#1E293B] mb-6 flex items-center gap-2">
              {t('liveSessions.detail.features')}
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className={`flex items-center justify-between p-4 rounded-xl border ${attrs.enable_chat ? 'bg-[#F0FDF4] border-[#DCFCE7]' : 'bg-[#F8FAFC] border-[#F1F5F9] opacity-50'
                }`}>
                <div className="flex items-center gap-3">
                  <MessageCircle className={`w-4 h-4 ${attrs.enable_chat ? 'text-[#10B981]' : 'text-[#94A3B8]'}`} />
                  <span className={`text-[13px] font-bold ${attrs.enable_chat ? 'text-[#166534]' : 'text-[#64748B]'}`}>
                    {t(attrs.enable_chat ? 'liveSessions.detail.chatEnabled' : 'liveSessions.detail.chatDisabled')}
                  </span>
                </div>
              </div>
              <div className={`flex items-center justify-between p-4 rounded-xl border ${attrs.enable_recording ? 'bg-[#FEF2F2] border-[#FECACA]' : 'bg-[#F8FAFC] border-[#F1F5F9] opacity-50'
                }`}>
                <div className="flex items-center gap-3">
                  <Disc className={`w-4 h-4 ${attrs.enable_recording ? 'text-[#EF4444]' : 'text-[#94A3B8]'}`} />
                  <span className={`text-[13px] font-bold ${attrs.enable_recording ? 'text-[#991B1B]' : 'text-[#64748B]'}`}>
                    {t(attrs.enable_recording ? 'liveSessions.detail.recordingEnabled' : 'liveSessions.detail.recordingDisabled')}
                  </span>
                </div>
              </div>
            </div> */}
          {/* </div> */}
        </div>
      </div>
    </div>
  );
}
