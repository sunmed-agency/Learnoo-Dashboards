'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Quiz } from '@/src/types';
import { ExamQuestionScreen } from '@/components/student/exams/ExamQuestionScreen';
import {
  isMultipleChoice,
  isQuestionCorrect,
  isShortAnswer,
  normalizeQuestions,
  questionAnswers,
} from '@/src/lib/student-exam-question-utils';
import { useExamCopyGuard } from '@/src/hooks/useExamCopyGuard';
import { reviewAnswerSummary, reviewSelectedIds } from '@/src/lib/student-exam-review';

import type { QuizAttemptResultResponse } from '@/src/types';

export function ExamAnswersReview({
  payload,
  fallbackQuiz,
  fallbackSelections,
  locale,
  onExitReview,
}: {
  payload: QuizAttemptResultResponse;
  fallbackQuiz?: Quiz;
  fallbackSelections?: Record<string, string[]>;
  locale: string;
  onExitReview: () => void;
}) {
  const tResult = useTranslations('courses.studentExamResult');
  const tTake = useTranslations('courses.studentTakeExam');
  const dir = locale === 'ar' ? 'rtl' : 'ltr';
  const quizObj = useMemo(() => {
    const pQuiz = (payload?.data?.quiz ?? payload?.quiz) as any;
    const hasQs = pQuiz?.attributes?.questions || pQuiz?.questions;
    return hasQs ? pQuiz : (fallbackQuiz ?? pQuiz);
  }, [payload, fallbackQuiz]);

  const questions = useMemo(() => {
    if (!quizObj) return [];
    // Ensure we safely have an attributes wrapper before passing to normalizeQuestions
    if (quizObj.attributes?.questions) {
      return normalizeQuestions(quizObj);
    }
    // Handle flat JSON layout gracefully if it happens to have questions array
    if (Array.isArray(quizObj.questions)) {
      return quizObj.questions.filter((q: any) => q?.attributes?.text?.trim());
    }
    return [];
  }, [quizObj]);
  const total = questions.length;
  useExamCopyGuard(total > 0);
  const [currentIndex, setCurrentIndex] = useState(0);

  const current = questions[currentIndex] ?? null;
  const qNum = currentIndex + 1;
  const isFirst = currentIndex <= 0;
  const isLast = total > 0 && currentIndex >= total - 1;

  const title = (quizObj?.title ?? quizObj?.attributes?.title)?.trim() ?? tTake('defaultExamTitle');
  const answers = current ? questionAnswers(current) : [];

  const userAnswers = (payload?.data?.answers ?? payload?.answers) || [];

  const currentUserAns = useMemo(() => {
    if (!current) return null;
    return userAnswers.find(ua => String((ua as any).attributes?.quiz_question_id ?? (ua as any).quiz_question_id) === String(current.id));
  }, [current, userAnswers]);

  const userAnsText = (currentUserAns as any)?.attributes?.answer_text ?? (currentUserAns as any)?.answer_text ?? '';

  const selectedForCurrent = useMemo(() => {
    if (!current) return [];
    return reviewSelectedIds({
      row: currentUserAns,
      options: answers,
      localSelection: fallbackSelections?.[String(current.id)],
      isShortAnswer: isShortAnswer(current),
    });
  }, [current, currentUserAns, answers, fallbackSelections]);

  const shortTextValue = current && (current.attributes ?? (current as any)).type === 'short_answer' ? userAnsText : '';
  const isCorrectBackend = (currentUserAns as any)?.attributes?.is_correct ?? (currentUserAns as any)?.is_correct;

  const questionCorrect = isCorrectBackend != null ? Boolean(isCorrectBackend) : isQuestionCorrect(current, selectedForCurrent);
  const reviewCorrectProp: boolean = questionCorrect === true;
  const summary = reviewAnswerSummary({ options: answers, selectedIds: selectedForCurrent, questionCorrect: reviewCorrectProp });
  const isShort = current ? isShortAnswer(current) : false;
  // A written answer the teacher marked: their marks and comment.
  const ansRow = ((currentUserAns as any)?.attributes ?? currentUserAns ?? {}) as { reviewed_at?: string | null; score_earned?: number | string; admin_feedback?: string | null };
  const teacherMark = isShort && ansRow.reviewed_at ? ansRow : null;
  const questionMarks = Number(((current as any)?.attributes ?? current ?? {}).score ?? 0);

  const goPrev = () => setCurrentIndex((i) => Math.max(0, i - 1));
  const goNext = () => setCurrentIndex((i) => Math.min(total - 1, i + 1));

  if (!current || total === 0) {
    return null;
  }

  return (
    <ExamQuestionScreen
      dir={dir}
      examTitle={title}
      questionBadgeText={tTake('questionBadge', { n: qNum })}
      questionProgressText={tTake('questionProgress', { current: qNum, total })}
      currentQuestionNumber={qNum}
      totalQuestions={total}
      question={current}
      answers={answers}
      headerBleed={false}
      mode="review"
      selectedIds={selectedForCurrent}
      shortText={shortTextValue}
      reviewQuestionCorrect={reviewCorrectProp}
      feedbackLabel={tResult('feedbackLabel')}
      noAnswerOptionsText={tResult('reviewNoAnswerOptions')}
      shortAnswerPlaceholder={tTake('shortAnswerPlaceholder')}
      shortAnswerAriaLabel={tTake('shortAnswerAriaLabel')}
      awaitingGradingLabel={tTake('awaitingGrading')}
      reviewAnswerSummary={
        teacherMark ? (
          <div data-testid="review-teacher-mark" className="mt-1 rounded-lg border border-blue-600/40 bg-blue-50 px-3 py-2.5 text-blue-800 sm:px-4">
            <p className="text-xs font-bold sm:text-[13px]">{tResult('teacherMark', { earned: Number(teacherMark.score_earned ?? 0), total: questionMarks })}</p>
            {teacherMark.admin_feedback ? (
              <p dir="auto" className="mt-1 whitespace-pre-wrap break-words text-start text-sm leading-relaxed">{teacherMark.admin_feedback}</p>
            ) : null}
          </div>
        ) : isShort || answers.length === 0 ? null : (
          <div className="mt-1 flex flex-col gap-2">
            <div
              data-testid="review-your-answer"
              className={`rounded-lg border px-3 py-2.5 sm:px-4 ${reviewCorrectProp ? 'border-emerald-600/50 bg-emerald-50 text-emerald-700' : 'border-red-600/50 bg-red-50 text-red-700'}`}
            >
              <p className="text-xs font-bold sm:text-[13px]">
                {reviewCorrectProp ? tResult('reviewYourAnswerCorrect') : tResult('reviewYourAnswer')}
              </p>
              {(summary.chosen.length > 0 ? summary.chosen : [tResult('reviewNoAnswer')]).map((line, i) => (
                <p key={i} dir="auto" className="whitespace-pre-wrap break-words text-start text-sm font-semibold leading-relaxed">
                  {line}
                </p>
              ))}
            </div>
            {summary.correct.length > 0 ? (
              <div data-testid="review-correct-answer" className="rounded-lg border border-emerald-600/50 bg-emerald-50 px-3 py-2.5 text-emerald-700 sm:px-4">
                <p className="text-xs font-bold sm:text-[13px]">{tResult('reviewCorrectAnswer')}</p>
                {summary.correct.map((line, i) => (
                  <p key={i} dir="auto" className="whitespace-pre-wrap break-words text-start text-sm font-semibold leading-relaxed">
                    {line}
                  </p>
                ))}
              </div>
            ) : null}
          </div>
        )
      }
      articleFooter={
        <>
          <p className="text-xs text-[#94A3B8] sm:text-[13px]">
            {isMultipleChoice(current) ? tResult('reviewMultipleType') : '\u00a0'}
          </p>
          <div className="flex flex-row flex-wrap items-stretch justify-end gap-2 self-stretch sm:self-auto">
            <button
              type="button"
              onClick={goPrev}
              disabled={isFirst}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-4 text-xs font-bold text-[#334155] transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 sm:h-11 sm:rounded-xl sm:px-5 sm:text-sm"
            >
              <ChevronLeft className="size-4 shrink-0 rtl:rotate-180" aria-hidden />
              {tResult('reviewPreviousQuestion')}
            </button>
            {!isLast ? (
              <button
                type="button"
                onClick={goNext}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#2D46D9] px-5 text-xs font-bold text-white transition-colors hover:bg-[#2438c4] sm:h-11 sm:rounded-xl sm:px-6 sm:text-sm"
              >
                {tTake('nextQuestion')}
                <ChevronRight className="size-4 shrink-0 rtl:rotate-180" aria-hidden />
              </button>
            ) : (
              <button
                type="button"
                onClick={onExitReview}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#2D46D9] px-5 text-xs font-bold text-white transition-colors hover:bg-[#2438c4] sm:h-11 sm:rounded-xl sm:px-6 sm:text-sm"
              >
                {tResult('backFromReview')}
              </button>
            )}
          </div>
        </>
      }
      belowArticle={
        <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600 sm:text-sm">
          {tResult('reviewReadOnlyHint')}
        </p>
      }
    />
  );
}
