"use client";

import { toApiDateTime, toLocalDateTime } from '@/src/lib/platform-date-time';

import React, { useState, ChangeEvent, useEffect } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ChevronLeft, Info } from 'lucide-react';
import Link from 'next/link';
import { api } from '@/src/lib/api';
import { CreateLiveRoomRequest } from '@/src/types';
import { CourseTreeSelect } from '@/src/components/admin/CourseTreeSelect';
import { LiveLecturePicker, liveLectureFields, type LiveLectureChoice } from '@/components/live-sessions/LiveLecturePicker';
import { useRouter, useParams } from 'next/navigation';
import { toast } from 'react-hot-toast';

export default function EditSessionPage() {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const params = useParams();
  const roomId = params.id;
  const [isFetchingSession, setIsFetchingSession] = useState(true);
  const [loading, setLoading] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [formData, setFormData] = useState<{
    course_ids: string[];
    title: string;
    description: string;
    started_at: string;
    ended_at: string;
    publication_status: 'draft' | 'active';
    max_students: number;
    max_join_time: number | string;
    is_public: string;
  }>({
    course_ids: [],
    title: '',
    description: '',
    started_at: '',
    ended_at: '',
    publication_status: 'draft',
    max_students: 50,
    max_join_time: 15,
    is_public: 'true'
  });

  useEffect(() => {
    if (!roomId || roomId === 'undefined') {
      return;
    }
    const fetchSession = async () => {
      try {
        const response = await api.liveRooms.get(Number(roomId));
        const room = response.data.attributes || response.data || {};

        // Handle course_ids extraction based on backend response
        let cIds: string[] = [];
        try {
          if (room.course_ids) {
            cIds = room.course_ids.map(String);
          } else if (room.courses?.data) {
            cIds = room.courses.data.map(c => String(c.id));
          } else if (room.course?.data?.id) {
            cIds = [String(room.course.data.id)];
          } else if ((response.data as any)?.relationships?.course?.data?.id) {
            cIds = [String((response.data as any).relationships.course.data.id)];
          }
        } catch (e) { console.error('course processing error', e); }



        setLectureChoice(room.lesson?.lecture_id ? String(room.lesson.lecture_id) : 'new');
        setFormData({
          title: room.title || '',
          description: room.description || '',
          started_at: toLocalDateTime(room.started_at),
          ended_at: toLocalDateTime(room.ended_at || ''),
          publication_status: room.publication_status || 'active',
          max_students: room.max_students || 50,
          max_join_time: room.max_join_time || 15,
          is_public: room.is_public !== undefined ? String(room.is_public) : 'true',
          course_ids: cIds
        });
      } catch (error) {
        console.error('Error fetching session:', error);
      } finally {
        setIsFetchingSession(false);
      }
    };
    fetchSession();
  }, [roomId]);

  const [lectureChoice, setLectureChoice] = useState<LiveLectureChoice>('new');

  const handleChange = (e: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async () => {
    if (formData.course_ids.length === 0 || !formData.title || !formData.started_at || !formData.ended_at || new Date(formData.ended_at) <= new Date(formData.started_at)) {
      toast.error(t('liveSessions.schedule.validation.fillRequired'));
      return;
    }

    setLoading(true);
    setSubmitError(null);
    try {
      // Format started_at as Y-m-d H:i:s


      const requestData: CreateLiveRoomRequest = {
        course_ids: formData.course_ids.map(Number),
        title: formData.title,
        description: formData.description,
        started_at: toApiDateTime(formData.started_at),
        ended_at: formData.ended_at ? toApiDateTime(formData.ended_at) : undefined,
        publication_status: formData.publication_status,
        max_students: Number(formData.max_students),
        max_join_time: formData.max_join_time ? Number(formData.max_join_time) : null,
        is_public: formData.is_public,
        ...liveLectureFields(lectureChoice),
      };

      await api.liveRooms.update(Number(roomId), requestData);
      toast.success(t('liveSessions.edit.success'));
      router.push('/doctor/live-sessions');
    } catch (error: any) {
      console.error('Error scheduling session:', error);
      toast.error(error.message || t('liveSessions.edit.error'));
      // Also kept above the button: on phones the toast is easy to miss (e.g. the limit on sessions at once).
      setSubmitError(error.message || t('liveSessions.edit.error'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-8 pb-12">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Link href="/doctor/live-sessions">
          <button className="p-2 hover:bg-[#F1F5F9] rounded-full transition-colors border border-transparent hover:border-[#E2E8F0]">
            <ChevronLeft className="w-6 h-6 text-[#1E293B] rtl:rotate-180" />
          </button>
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-[#1E293B]">{t('liveSessions.edit.pageTitle')}</h1>
          <p className="text-[#64748B] text-[14px]">{t('liveSessions.edit.pageDescription')}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Main Form */}
        <div className="lg:col-span-2 flex flex-col gap-8">
          {/* Session Details Card */}
          <div className="bg-white border border-[#F1F5F9] rounded-2xl p-8 shadow-sm">
            <h2 className="text-[16px] font-bold text-[#1E293B] mb-6 flex items-center gap-2">
              {t('liveSessions.edit.sessionDetails')}
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Session Title */}
              <div className="md:col-span-2 flex flex-col gap-2">
                <label className="text-[13px] font-bold text-[#1E293B]">{t('liveSessions.schedule.sessionTitle')}</label>
                <input
                  type="text"
                  name="title"
                  value={formData.title}
                  onChange={handleChange}
                  placeholder={t('liveSessions.schedule.titlePlaceholder')}
                  className="w-full px-4 py-3 rounded-xl border border-[#E2E8F0] focus:ring-2 focus:ring-[#2563EB] focus:border-transparent outline-none transition-all text-[14px]"
                />
              </div>

              <CourseTreeSelect
                value={formData.course_ids}
                multiple={true}
                onMultiChange={(val) => { setFormData(prev => ({ ...prev, course_ids: val as string[] })); }}
                label={t('liveSessions.schedule.course')}
                required
              />

              <LiveLecturePicker courseIds={formData.course_ids} value={lectureChoice} onChange={setLectureChoice} />

              {/* Session Type */}
              <div className="flex flex-col gap-2">
                <label className="text-[13px] font-bold text-[#1E293B]">{t('liveSessions.sessionType')} *</label>
                <select
                  name="is_public"
                  value={formData.is_public}
                  onChange={handleChange}
                  className="w-full px-4 py-3 rounded-xl border border-[#E2E8F0] focus:ring-2 focus:ring-[#2563EB] focus:border-transparent outline-none transition-all text-[14px]"
                >
                  <option value="true">{t('liveSessions.public')}</option>
                  <option value="false">{t('liveSessions.private')}</option>
                  <option value="included">{t('liveSessions.included')}</option>
                </select>
              </div>

              {/* Start Time */}
              <div className="flex flex-col gap-2">
                <label className="text-[13px] font-bold text-[#1E293B]">{t('liveSessions.schedule.startTime')} *</label>
                <input
                  type="datetime-local"
                  name="started_at"
                  value={formData.started_at}
                  onChange={handleChange}
                  className="w-full px-4 py-3 rounded-xl border border-[#E2E8F0] focus:ring-2 focus:ring-[#2563EB] focus:border-transparent outline-none transition-all text-[14px]"
                />
              </div>

              <label className="flex flex-col gap-2 text-sm font-bold">
                {locale === 'ar' ? 'وقت نهاية الجلسة' : 'Session end time'}
                <input type="datetime-local" name="ended_at" value={formData.ended_at} onChange={handleChange} className="rounded-xl border p-3" />
              </label>
              <label className="flex flex-col gap-2 text-sm font-bold">
                {locale === 'ar' ? 'حالة النشر' : 'Publication status'}
                <select name="publication_status" value={formData.publication_status} onChange={handleChange} className="rounded-xl border p-3">
                  <option value="draft">{locale === 'ar' ? 'مسودة' : 'Draft'}</option>
                  <option value="active">{locale === 'ar' ? 'نشط' : 'Active'}</option>
                </select>
              </label>
              {/* Max Students */}
              <div className="flex flex-col gap-2">
                <label className="text-[13px] font-bold text-[#1E293B]">{t('liveSessions.schedule.maxStudents')}</label>
                <input
                  type="number"
                  name="max_students"
                  value={formData.max_students}
                  onChange={handleChange}
                  className="w-full px-4 py-3 rounded-xl border border-[#E2E8F0] focus:ring-2 focus:ring-[#2563EB] focus:border-transparent outline-none transition-all text-[14px]"
                />
              </div>

              {/* Max Join Time */}
              <div className="flex flex-col gap-2">
                <label className="text-[13px] font-bold text-[#1E293B]">{t('liveSessions.schedule.maxJoinTime')}</label>
                <input
                  type="number"
                  name="max_join_time"
                  value={formData.max_join_time}
                  onChange={handleChange}
                  min={0}
                  placeholder="15"
                  className="w-full px-4 py-3 rounded-xl border border-[#E2E8F0] focus:ring-2 focus:ring-[#2563EB] focus:border-transparent outline-none transition-all text-[14px]"
                />
                <p className="text-[11px] text-[#94A3B8]">{t('liveSessions.schedule.maxJoinTimeHint')}</p>
              </div>

              {/* Description */}
              <div className="md:col-span-2 flex flex-col gap-2">
                <label className="text-[13px] font-bold text-[#1E293B]">{t('liveSessions.schedule.description')}</label>
                <textarea
                  name="description"
                  value={formData.description}
                  onChange={handleChange}
                  rows={4}
                  placeholder={t('liveSessions.schedule.descriptionPlaceholder')}
                  className="w-full px-4 py-3 rounded-xl border border-[#E2E8F0] focus:ring-2 focus:ring-[#2563EB] focus:border-transparent outline-none transition-all text-[14px] resize-none"
                />
              </div>
            </div>
          </div>

        </div>

        {/* Form Summary & Actions */}
        <div className="flex flex-col gap-6">
          <div className="bg-[#F8FAFF] border border-[#E0E7FF] rounded-2xl p-6 flex flex-col gap-4">
            <div className="flex items-center gap-3 text-[#2563EB] mb-2">
              <Info className="w-5 h-5" />
              <span className="font-bold text-[14px]">{t('liveSessions.schedule.quickHelp')}</span>
            </div>
            <p className="text-[12.5px] text-[#475569] leading-relaxed">
              {t('liveSessions.schedule.helpText')}
            </p>
            <ul className="text-[12.5px] text-[#475569] flex flex-col gap-2 mt-2">
              <li className="flex items-center gap-2">• {t('liveSessions.schedule.helpItems.notify')}</li>
              <li className="flex items-center gap-2">• {t('liveSessions.schedule.helpItems.links')}</li>
              <li className="flex items-center gap-2">• {t('liveSessions.schedule.helpItems.recording')}</li>
            </ul>
          </div>

          <div className="flex flex-col gap-3">
            {submitError ? (
              <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] font-semibold leading-relaxed text-red-700">{submitError}</p>
            ) : null}
            <button
              onClick={handleSubmit}
              disabled={loading}
              className="w-full py-3.5 bg-[#2563EB] text-white rounded-xl font-bold text-[14px] hover:bg-[#1D4ED8] transition-all shadow-lg shadow-blue-100 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? t('liveSessions.edit.updating') : t('liveSessions.edit.updateButton')}
            </button>
            <Link href="/doctor/live-sessions">
              <button className="w-full py-3.5 bg-white border border-[#E2E8F0] text-[#64748B] rounded-xl font-bold text-[14px] hover:bg-[#F8FAFC] transition-all text-center">
                {t('liveSessions.schedule.cancel')}
              </button>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
