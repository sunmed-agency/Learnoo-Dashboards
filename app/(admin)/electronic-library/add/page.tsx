'use client';

import React, { useState, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowLeft, Loader2, ChevronDown, ChevronRight, FolderOpen, BookOpen } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCreateLibrary } from '@/src/hooks/useLibraries';
import { useCurrentUser } from '@/src/hooks/useAuth';
import { CourseTreeSelect } from '@/src/components/admin/CourseTreeSelect';

export default function AddLibraryItemPage() {
  const t = useTranslations();
  const router = useRouter();
  const { mutate: createLibrary, isLoading, progress } = useCreateLibrary();
  const { canUseActivations } = useCurrentUser();

  const [coverImage, setCoverImage] = useState<File | null>(null);
  const [coverImagePreview, setCoverImagePreview] = useState('');
  const [attachments, setAttachments] = useState<File[]>([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [courseIds, setCourseIds] = useState<string[]>([]);
  const [materialType, setMaterialType] = useState('booklet');
  const [codeActivation, setCodeActivation] = useState(false);
  const [isPublish, setIsPublish] = useState(false);
  const [downloadable, setDownloadable] = useState(true);
  const [price, setPrice] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  function getPreviewUrl(path: string | null): string {
    if (!path) return '';
    if (path.startsWith('blob:')) return path;
    return path;
  }

  const MATERIAL_TYPES = [
    { value: 'booklet', label: t('electronicLibrary.filters.booklet') },
    { value: 'reference', label: t('electronicLibrary.filters.reference') },
    { value: 'guide', label: t('electronicLibrary.filters.guide') }
  ];

  const validate = () => {
    const newErrors: Record<string, string> = {};
    if (!title.trim()) newErrors.title = t('electronicLibrary.add.fields.titleRequired');
    if (!description.trim()) newErrors.description = t('electronicLibrary.add.fields.descriptionRequired');
    if (courseIds.length === 0) newErrors.courseIds = t('electronicLibrary.add.fields.courseRequired');
    if (!price.trim() || isNaN(parseFloat(price))) newErrors.price = t('electronicLibrary.add.fields.priceRequired');
    if (!coverImage) newErrors.coverImage = t('electronicLibrary.add.fields.coverImageRequired');
    if (attachments.length === 0) newErrors.attachment = t('electronicLibrary.add.fields.attachmentRequired');
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleCoverImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setCoverImage(file);
      setCoverImagePreview(URL.createObjectURL(file));
    }
  };

  const handleAttachmentChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setAttachments([file]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    try {
      await createLibrary({
        cover_image: coverImage!,
        title: title.trim(),
        description: description.trim(),
        attachment: attachments[0],
        course_ids: courseIds.map(id => parseInt(id)),
        material_type: materialType as any,
        code_activation: codeActivation,
        is_publish: isPublish,
        downloadable: downloadable,
        price: parseFloat(price)
      });
      router.push('/electronic-library');
    } catch {
      // Error handled by hook
    }
  };

  return (
    <div className="flex flex-col gap-8 max-w-5xl mx-auto pb-12">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Link
          href="/electronic-library"
          className="p-2.5 bg-white border border-[#E2E8F0] rounded-xl text-[#64748B] hover:text-[#1E293B] hover:shadow-sm transition-all"
        >
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-[#1E293B]">{t('electronicLibrary.add.pageTitle')}</h1>
          <p className="text-sm text-[#64748B] mt-0.5">{t('electronicLibrary.add.pageDescription')}</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="flex flex-col gap-6">
        {/* Item Details Section */}
        <section className="bg-white rounded-2xl border border-[#F1F5F9] shadow-sm  p-6 flex flex-col gap-6">
          <h2 className="text-base font-bold text-[#1E293B]">{t('electronicLibrary.add.sections.itemDetails')}</h2>

          {/* Title */}
          <div className="flex flex-col gap-2">
            <label className="text-[13px] font-bold text-[#475569]">{t('electronicLibrary.add.fields.title')} <span className="text-[#EF4444]">*</span></label>
            <input
              type="text"
              placeholder={t('electronicLibrary.add.fields.titlePlaceholder')}
              className={`w-full px-4 py-3 bg-white border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#2137D6] transition-all placeholder:text-[#94A3B8] ${errors.title ? 'border-[#EF4444]' : 'border-[#E2E8F0]'}`}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            {errors.title && <p className="text-xs text-[#EF4444]">{errors.title}</p>}
          </div>

          {/* Description */}
          <div className="flex flex-col gap-2">
            <label className="text-[13px] font-bold text-[#475569]">{t('electronicLibrary.add.fields.description')} <span className="text-[#EF4444]">*</span></label>
            <textarea
              placeholder={t('electronicLibrary.add.fields.descriptionPlaceholder')}
              rows={4}
              className={`w-full px-4 py-3 bg-white border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#2137D6] transition-all placeholder:text-[#94A3B8] resize-none ${errors.description ? 'border-[#EF4444]' : 'border-[#E2E8F0]'}`}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            {errors.description && <p className="text-xs text-[#EF4444]">{errors.description}</p>}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Course */}
            <div className="md:col-span-2">
              <CourseTreeSelect
                label={t('electronicLibrary.add.fields.course')}
                required
                multiple
                value={courseIds}
                onMultiChange={(val) => setCourseIds(val)}
              />
              {errors.courseIds && <p className="text-xs text-[#EF4444] mt-1">{errors.courseIds}</p>}
            </div>

            {/* Material Type */}
            <div className="flex flex-col gap-2">
              <label className="text-[13px] font-bold text-[#475569]">{t('electronicLibrary.add.fields.materialType')}</label>
              <div className="relative">
                <select
                  className="w-full px-4 py-3 bg-white border border-[#E2E8F0] rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#2137D6] transition-all appearance-none cursor-pointer"
                  value={materialType}
                  onChange={(e) => setMaterialType(e.target.value)}
                >
                  {MATERIAL_TYPES.map((type) => (
                    <option key={type.value} value={type.value}>{type.label}</option>
                  ))}
                </select>
                <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-[#94A3B8] pointer-events-none" />
              </div>
            </div>
          </div>

          {/* Price */}
          <div className="flex flex-col gap-2">
            <label className="text-[13px] font-bold text-[#475569]">{t('electronicLibrary.add.fields.price')} <span className="text-[#EF4444]">*</span></label>
            <input
              type="number"
              step="0.01"
              placeholder={t('electronicLibrary.add.fields.pricePlaceholder')}
              className={`w-full px-4 py-3 bg-white border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#2137D6] transition-all placeholder:text-[#94A3B8] ${errors.price ? 'border-[#EF4444]' : 'border-[#E2E8F0]'}`}
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
            {errors.price && <p className="text-xs text-[#EF4444]">{errors.price}</p>}
          </div>
        </section>

        {/* Cover Image Section */}
        <section className="bg-white rounded-2xl border border-[#F1F5F9] shadow-sm overflow-hidden p-6 flex flex-col gap-4">
          <h2 className="text-base font-bold text-[#1E293B]">{t('electronicLibrary.add.sections.coverImage')}</h2>
          <div className="flex flex-col gap-4">
            {/* Preview */}
            {coverImagePreview && (
              <div className="relative w-full h-48 rounded-xl overflow-hidden bg-[#F8FAFC]">
                <img
                  src={getPreviewUrl(coverImagePreview)}
                  alt="Cover preview"
                  className="w-full h-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => {
                    setCoverImage(null);
                    setCoverImagePreview('');
                  }}
                  className="absolute top-2 right-2 p-1.5 bg-white rounded-lg shadow-sm hover:bg-red-50 text-[#64748B] hover:text-[#EF4444] transition-all"
                >
                  ×
                </button>
              </div>
            )}

            {/* Upload Input */}
            <div className="flex flex-col gap-2">
              <label className="text-[13px] font-bold text-[#475569]">{t('electronicLibrary.add.fields.uploadCoverImage')}</label>
              <div className="relative">
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleCoverImageChange}
                  className="hidden"
                  id="coverImageUpload"
                />
                <label
                  htmlFor="coverImageUpload"
                  className="flex items-center justify-center w-full px-4 py-3 bg-[#F8FAFC] border border-dashed border-[#CBD5E1] rounded-xl text-sm text-[#64748B] hover:bg-[#F1F5F9] hover:border-[#94A3B8] transition-all cursor-pointer"
                >
                  {coverImage ? coverImage.name : t('electronicLibrary.add.fields.clickToUploadImage')}
                </label>
              </div>
              {errors.coverImage && <p className="text-xs text-[#EF4444]">{errors.coverImage}</p>}
              <p className="text-xs text-[#94A3B8]">{t('electronicLibrary.add.fields.supportedFormats')}</p>
            </div>
          </div>
        </section>

        {/* Attachment Section */}
        <section className="bg-white rounded-2xl border border-[#F1F5F9] shadow-sm overflow-hidden p-6 flex flex-col gap-4">
          <h2 className="text-base font-bold text-[#1E293B]">{t('electronicLibrary.add.sections.attachment')}</h2>
          <div className="flex flex-col gap-4">
            {/* Selected File Display */}
            {attachments.map((file, index) => (
              <div key={index} className="flex items-center gap-3 p-3 bg-[#F8FAFC] rounded-xl border border-[#E2E8F0]">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-[#1E293B] truncate">{file.name}</p>
                  <p className="text-xs text-[#94A3B8]">{(file.size / 1024 / 1024).toFixed(2)} MB</p>
                </div>
                <button
                  type="button"
                  onClick={() => setAttachments([])}
                  className="p-1.5 hover:bg-red-50 text-[#64748B] hover:text-[#EF4444] rounded-lg transition-all"
                >
                  ×
                </button>
              </div>
            ))}

            {/* Upload Input */}
            <div className="flex flex-col gap-2">
              <label className="text-[13px] font-bold text-[#475569]">{t('electronicLibrary.add.fields.uploadFile')}</label>
              <div className="relative">
                <input
                  type="file"
                  onChange={handleAttachmentChange}
                  className="hidden"
                  id="attachmentUpload"
                />
                <label
                  htmlFor="attachmentUpload"
                  className="flex items-center justify-center w-full px-4 py-3 bg-[#F8FAFC] border border-dashed border-[#CBD5E1] rounded-xl text-sm text-[#64748B] hover:bg-[#F1F5F9] hover:border-[#94A3B8] transition-all cursor-pointer"
                >
                  {attachments.length > 0 ? t('electronicLibrary.add.fields.changeFile') : t('electronicLibrary.add.fields.clickToUploadFile')}
                </label>
              </div>
              {errors.attachment && <p className="text-xs text-[#EF4444]">{errors.attachment}</p>}
              <p className="text-xs text-[#94A3B8]">{t('electronicLibrary.add.fields.fileTypes')}</p>
            </div>
          </div>
        </section>

        {/* Settings Section */}
        <section className="bg-white rounded-2xl border border-[#F1F5F9] shadow-sm overflow-hidden p-6 flex flex-col gap-6">
          <h2 className="text-base font-bold text-[#1E293B]">{t('electronicLibrary.add.sections.settings')}</h2>

          {/* Code Activation */}
          {canUseActivations && (
            <div className="flex items-center justify-between">
              <div className="flex flex-col gap-1">
                <span className="text-[14px] font-bold text-[#1E293B]">{t('electronicLibrary.add.settings.codeActivation')}</span>
                <span className="text-[13px] text-[#64748B]">{t('electronicLibrary.add.settings.codeActivationDescription')}</span>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  className="sr-only peer"
                  checked={codeActivation}
                  onChange={(e) => setCodeActivation(e.target.checked)}
                />
                <div className="w-11 h-6 bg-[#E2E8F0] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#2137D6]"></div>
              </label>
            </div>
          )}

          {/* Publish Status */}
          <div className="flex items-center justify-between">
            <div className="flex flex-col gap-1">
              <span className="text-[14px] font-bold text-[#1E293B]">{t('electronicLibrary.add.settings.publishItem')}</span>
              <span className="text-[13px] text-[#64748B]">{t('electronicLibrary.add.settings.publishItemDescription')}</span>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                className="sr-only peer"
                checked={isPublish}
                onChange={(e) => setIsPublish(e.target.checked)}
              />
              <div className="w-11 h-6 bg-[#E2E8F0] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#2137D6]"></div>
            </label>
          </div>

          {/* Downloadable Toggle */}
          <div className="flex items-center justify-between">
            <div className="flex flex-col gap-1">
              <span className="text-[14px] font-bold text-[#1E293B]">{t('electronicLibrary.add.settings.downloadable')}</span>
              <span className="text-[13px] text-[#64748B]">{t('electronicLibrary.add.settings.downloadableDescription')}</span>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                className="sr-only peer"
                checked={downloadable}
                onChange={(e) => setDownloadable(e.target.checked)}
              />
              <div className="w-11 h-6 bg-[#E2E8F0] peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#2137D6]"></div>
            </label>
          </div>
        </section>

        {/* Upload Progress */}
        {isLoading && progress > 0 && (
          <div className="bg-white rounded-2xl border border-[#F1F5F9] shadow-sm p-6">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-bold text-[#1E293B]">{t('electronicLibrary.uploading')}</span>
              <span className="text-sm font-bold text-[#2137D6]">{progress}%</span>
            </div>
            <div className="w-full bg-[#F1F5F9] rounded-full h-2.5 overflow-hidden">
              <div
                className="bg-[#2137D6] h-2.5 rounded-full transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex items-center justify-end gap-4 mt-2">
          <button
            type="button"
            onClick={() => router.push('/electronic-library')}
            className="px-6 py-2.5 bg-white border border-[#E2E8F0] rounded-xl text-sm font-bold text-[#64748B] hover:bg-[#F8FAFC] transition-all"
          >
            {t('electronicLibrary.add.buttons.cancel')}
          </button>
          <button
            type="submit"
            disabled={isLoading}
            className="flex items-center gap-2 px-6 py-2.5 bg-[#2137D6] hover:bg-[#1a2bb3] text-white rounded-xl text-sm font-bold transition-all shadow-lg shadow-blue-200 disabled:opacity-50"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {t('electronicLibrary.add.buttons.adding')}
              </>
            ) : (
              t('electronicLibrary.add.buttons.addToLibrary')
            )}
          </button>
        </div>
      </form>
    </div>
  );
}