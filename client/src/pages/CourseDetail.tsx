import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { getCourseById } from '../api/courses';
import type { Course } from '../api/courses';
import { enrollInCourse, checkEnrollment } from '../api/enrollments';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { getAssignmentsByCourse, submitAssignment, getMySubmission } from '../api/assignments';
import type { Assignment, Submission } from '../api/assignments';
import { uploadFile } from '../api/upload';
import { markLessonComplete, unmarkLessonComplete, getCourseProgress } from '../api/progress';
import { getQuizByLesson, submitQuiz, getMyQuizSubmission, getQuizReview, forfeitQuiz } from '../api/quizzes';
import type { Quiz, QuizSubmission, QuizReviewItem } from '../api/quizzes';
import { getAnnouncementsByCourse } from '../api/announcement';
import type { Announcement } from '../api/announcement';
import { issueCertificate, getMyCertificate, downloadCertificate } from '../api/certificate';
import type { Certificate } from '../api/certificate';
import { getCourseReviews, createReview, getMyReview, deleteReview } from '../api/review';
import type { Review } from '../api/review';
import { summarizeLesson } from '../api/lessons';
import StudyAssistant from '../components/StudyAssistant';
import TopBar from '../components/TopBar';
import { SkeletonLine } from '../components/Skeleton';
import EmptyState from '../components/EmptyState';
import StarRating from '../components/StarRating';
import './CourseDetail.css';

const getEmbedUrl = (url: string) => {
  const ytMatch = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]+)/);
  if (ytMatch) return `https://www.youtube.com/embed/${ytMatch[1]}`;
  return null;
};

const formatLessonBlocks = (raw: string) => {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const blocks: Array<{ type: 'paragraph' | 'list-item'; text: string }> = [];
  const listStartRe = /^\s*(?:\d+[.)]|[-•*])\s+/;
  const endsSentenceRe = /[.!?:;]\s*$/;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      // Blank line forces next line to start a new block
      blocks.push({ type: 'paragraph', text: '' });
      continue;
    }

    const isList = listStartRe.test(line);
    const prev = blocks[blocks.length - 1];

    if (isList) {
      blocks.push({ type: 'list-item', text: line });
      continue;
    }

    if (!prev || prev.text === '') {
      if (prev && prev.text === '') blocks.pop();
      blocks.push({ type: 'paragraph', text: line });
      continue;
    }

    const prevEndsSentence = endsSentenceRe.test(prev.text);
    const startsLower = /^[a-z0-9(\["'“‘]/.test(line);
    const prevEndsConnector = /(?:,|\b(?:and|or|to|of|in|for|with|the|a|an|that|which|is|are|was|were|by|from|as|on|at))\s*$/i.test(prev.text);

    if (!prevEndsSentence && (startsLower || prevEndsConnector)) {
      prev.text = `${prev.text} ${line}`;
    } else {
      blocks.push({ type: 'paragraph', text: line });
    }
  }

  return blocks.filter((b) => b.text.length > 0);
};

const CourseDetail = () => {
  const { courseId } = useParams<{ courseId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { showToast } = useToast();
  const [course, setCourse] = useState<Course | null>(null);
  const [enrolled, setEnrolled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [enrolling, setEnrolling] = useState(false);
  const [enrollError, setEnrollError] = useState('');
  const [enrollPasswordInput, setEnrollPasswordInput] = useState('');
  const [openLessonId, setOpenLessonId] = useState<string | null>(null);

  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [mySubmissions, setMySubmissions] = useState<Record<string, Submission | null>>({});
  const [uploadingFor, setUploadingFor] = useState<string | null>(null);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);

  const [completedLessonIds, setCompletedLessonIds] = useState<Set<string>>(new Set());
  const [progressPct, setProgressPct] = useState(0);
  const [markingId, setMarkingId] = useState<string | null>(null);

  const [quizzesByLesson, setQuizzesByLesson] = useState<Record<string, Quiz | null>>({});
  const [quizSubmissions, setQuizSubmissions] = useState<Record<string, QuizSubmission | null>>({});
  const [quizAnswers, setQuizAnswers] = useState<Record<string, Record<string, string>>>({});
  const [submittingQuiz, setSubmittingQuiz] = useState<string | null>(null);
  const [quizResult, setQuizResult] = useState<Record<string, { score: number; correctCount: number; total: number }>>({});
  const [quizReviews, setQuizReviews] = useState<Record<string, QuizReviewItem[]>>({});
  const [showingReviewFor, setShowingReviewFor] = useState<string | null>(null);
  const [quizStarted, setQuizStarted] = useState<Record<string, boolean>>({});
  const [confirmingStart, setConfirmingStart] = useState<string | null>(null);

  const [certificate, setCertificate] = useState<Certificate | null>(null);
  const [issuingCert, setIssuingCert] = useState(false);
  const [downloadingCert, setDownloadingCert] = useState(false);
  const [certError, setCertError] = useState('');

  const [summaries, setSummaries] = useState<Record<string, string>>({});
  const [summarizingId, setSummarizingId] = useState<string | null>(null);
  const [summaryError, setSummaryError] = useState('');

  const [reviews, setReviews] = useState<Review[]>([]);
  const [avgRating, setAvgRating] = useState(0);
  const [myReview, setMyReview] = useState<Review | null>(null);
  const [reviewRating, setReviewRating] = useState(0);
  const [reviewComment, setReviewComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [isEditingReview, setIsEditingReview] = useState(false);
  const [isAddingReview, setIsAddingReview] = useState(false);
  const [deletingReview, setDeletingReview] = useState(false);

  const loadData = async () => {
    if (!courseId) return;
    try {
      const courseRes = await getCourseById(courseId);
      setCourse(courseRes.data);

      let isEnrolled = false;
      if (user?.role === 'STUDENT') {
        const enrollRes = await checkEnrollment(courseId);
        isEnrolled = enrollRes.data.enrolled;
        setEnrolled(isEnrolled);

        if (isEnrolled) {
          const progRes = await getCourseProgress(courseId);
          const ids = new Set(progRes.data.completedLessonIds);
          setCompletedLessonIds(ids);
          const total = courseRes.data.lessons?.length || 0;
          setProgressPct(total > 0 ? (ids.size / total) * 100 : 0);

          const certRes = await getMyCertificate(courseId);
          setCertificate(certRes.data);
        }
      }

      const assignRes = await getAssignmentsByCourse(courseId);
      setAssignments(assignRes.data);

      const annRes = await getAnnouncementsByCourse(courseId);
      setAnnouncements(annRes.data);

      const reviewsRes = await getCourseReviews(courseId);
      setReviews(reviewsRes.data.reviews);
      setAvgRating(reviewsRes.data.avgRating);

      if (user?.role === 'STUDENT') {
        const myRevRes = await getMyReview(courseId);
        setMyReview(myRevRes.data);
        if (myRevRes.data) {
          setReviewRating(myRevRes.data.rating);
          setReviewComment(myRevRes.data.comment || '');
        }
      }

      if (user?.role === 'STUDENT') {
        const subResults = await Promise.all(
          assignRes.data.map((a) => getMySubmission(a.id))
        );
        const subs: Record<string, Submission | null> = {};
        assignRes.data.forEach((a, idx) => {
          subs[a.id] = subResults[idx].data;
        });
        setMySubmissions(subs);
      }

      if (courseRes.data.lessons) {
        const quizResults = await Promise.all(
          (courseRes.data.lessons as any[]).map((l) => getQuizByLesson(l.id))
        );

        const quizzes: Record<string, Quiz | null> = {};
        (courseRes.data.lessons as any[]).forEach((l, idx) => {
          quizzes[l.id] = quizResults[idx].data;
        });
        setQuizzesByLesson(quizzes);

        if (user?.role === 'STUDENT') {
          const quizzesWithData = quizResults.filter((r) => r.data);
          const subResults = await Promise.all(
            quizzesWithData.map((r) => getMyQuizSubmission(r.data!.id))
          );
          const qSubs: Record<string, QuizSubmission | null> = {};
          quizzesWithData.forEach((r, idx) => {
            qSubs[r.data!.id] = subResults[idx].data;
          });
          setQuizSubmissions(qSubs);
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [courseId]);

  useEffect(() => {
    const activeQuizIds = Object.keys(quizStarted).filter(
      (id) => quizStarted[id] && !quizSubmissions[id] && !quizResult[id]
    );
    if (activeQuizIds.length === 0) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [quizStarted, quizSubmissions, quizResult]);

  const handleEnroll = async () => {
    if (!courseId) return;
    setEnrollError('');
    setEnrolling(true);
    try {
      await enrollInCourse(courseId, enrollPasswordInput || undefined);
      setEnrolled(true);
    } catch (err: any) {
      setEnrollError(err.response?.data?.error || 'Failed to enroll');
    } finally {
      setEnrolling(false);
    }
  };

  const handleSubmitAssignment = async (assignmentId: string, file: File) => {
    setUploadingFor(assignmentId);
    try {
      const uploadRes = await uploadFile(file);
      await submitAssignment(assignmentId, {
        fileUrl: uploadRes.data.fileUrl,
        fileName: uploadRes.data.fileName,
      });
      const subRes = await getMySubmission(assignmentId);
      setMySubmissions((prev) => ({ ...prev, [assignmentId]: subRes.data }));
    } catch (err) {
      console.error(err);
    } finally {
      setUploadingFor(null);
    }
  };

  const handleToggleComplete = async (lessonId: string) => {
    setMarkingId(lessonId);
    try {
      const isCompleted = completedLessonIds.has(lessonId);
      const res = isCompleted
        ? await unmarkLessonComplete(lessonId)
        : await markLessonComplete(lessonId);

      const newSet = new Set(completedLessonIds);
      if (isCompleted) newSet.delete(lessonId);
      else newSet.add(lessonId);
      setCompletedLessonIds(newSet);
      setProgressPct(res.data.progressPct);
    } catch (err) {
      console.error(err);
    } finally {
      setMarkingId(null);
    }
  };

  const handleAnswerChange = (quizId: string, questionId: string, value: string) => {
    setQuizAnswers((prev) => ({
      ...prev,
      [quizId]: { ...(prev[quizId] || {}), [questionId]: value },
    }));
  };

  const handleSubmitQuiz = async (quizId: string) => {
    setSubmittingQuiz(quizId);
    try {
      const answers = quizAnswers[quizId] || {};
      const res = await submitQuiz(quizId, answers);
      setQuizResult((prev) => ({ ...prev, [quizId]: res.data }));
      const subRes = await getMyQuizSubmission(quizId);
      setQuizSubmissions((prev) => ({ ...prev, [quizId]: subRes.data }));
    } catch (err: any) {
      console.error(err);
    } finally {
      setSubmittingQuiz(null);
    }
  };

  const handleConfirmStart = (quizId: string) => {
    setQuizStarted((prev) => ({ ...prev, [quizId]: true }));
    setConfirmingStart(null);
  };

  const handleBackClick = async () => {
    const activeQuizId = Object.keys(quizStarted).find(
      (id) => quizStarted[id] && !quizSubmissions[id] && !quizResult[id]
    );
    if (activeQuizId) {
      const confirmLeave = confirm('You have an active quiz in progress. Leaving now will forfeit it and score 0. Continue?');
      if (!confirmLeave) return;
      try {
        await forfeitQuiz(activeQuizId);
      } catch (err) {
        console.error(err);
      }
    }
    navigate(-1);
  };

  const handleToggleReview = async (quizId: string) => {
    if (showingReviewFor === quizId) {
      setShowingReviewFor(null);
      return;
    }
    if (!quizReviews[quizId]) {
      try {
        const res = await getQuizReview(quizId);
        setQuizReviews((prev) => ({ ...prev, [quizId]: res.data.review }));
      } catch (err) {
        console.error(err);
        return;
      }
    }
    setShowingReviewFor(quizId);
  };

  const handleGetCertificate = async () => {
    if (!courseId) return;
    setCertError('');
    setIssuingCert(true);
    try {
      const res = await issueCertificate(courseId);
      setCertificate(res.data);
    } catch (err: any) {
      setCertError(err.response?.data?.error || 'Failed to generate certificate');
    } finally {
      setIssuingCert(false);
    }
  };

  const handleDownloadCertificate = async () => {
    if (!certificate) return;
    setCertError('');
    setDownloadingCert(true);
    try {
      const res = await downloadCertificate(certificate.id);
      const url = URL.createObjectURL(res.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `certificate-${certificate.id}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setCertError(err.response?.data?.error || 'Failed to download certificate');
    } finally {
      setDownloadingCert(false);
    }
  };

  const handleSummarize = async (lessonId: string) => {
    setSummaryError('');
    setSummarizingId(lessonId);
    try {
      const res = await summarizeLesson(lessonId);
      setSummaries((prev) => ({ ...prev, [lessonId]: res.data.summary }));
    } catch (err: any) {
      setSummaryError(err.response?.data?.error || 'Failed to generate summary');
    } finally {
      setSummarizingId(null);
    }
  };

  const handleSubmitReview = async () => {
    if (!courseId || reviewRating === 0) return;
    setSubmittingReview(true);
    try {
      const isUpdate = !!myReview;
      const res = await createReview(courseId, reviewRating, reviewComment);
      setMyReview(res.data);
      setIsEditingReview(false);
      setIsAddingReview(false);
      const reviewsRes = await getCourseReviews(courseId);
      setReviews(reviewsRes.data.reviews);
      setAvgRating(reviewsRes.data.avgRating);
      showToast(isUpdate ? 'Review updated successfully!' : 'Thank you for your review!', 'success');
    } catch (err: any) {
      console.error(err);
      showToast(err.response?.data?.error || 'Failed to save review', 'error');
    } finally {
      setSubmittingReview(false);
    }
  };

  const handleDeleteReview = async () => {
    if (!courseId || !myReview) return;
    if (!window.confirm('Are you sure you want to delete your review?')) return;
    setDeletingReview(true);
    try {
      await deleteReview(courseId);
      setMyReview(null);
      setReviewRating(0);
      setReviewComment('');
      setIsEditingReview(false);
      setIsAddingReview(false);
      const reviewsRes = await getCourseReviews(courseId);
      setReviews(reviewsRes.data.reviews);
      setAvgRating(reviewsRes.data.avgRating);
      showToast('Your review was deleted', 'info');
    } catch (err: any) {
      console.error(err);
      showToast(err.response?.data?.error || 'Failed to delete review', 'error');
    } finally {
      setDeletingReview(false);
    }
  };

  if (loading) return (
    <div className="page-shell course-detail">
      <TopBar />
      <div className="page-content narrow">
        <SkeletonLine width="60px" height="12px" />
        <div style={{ marginTop: '16px' }}><SkeletonLine width="80%" height="32px" /></div>
        <div style={{ marginTop: '10px' }}><SkeletonLine width="40%" height="14px" /></div>
        <div style={{ marginTop: '16px' }}><SkeletonLine width="100%" height="14px" /></div>
        <div style={{ marginTop: '8px' }}><SkeletonLine width="90%" height="14px" /></div>
      </div>
    </div>
  );
  if (!course) return (
    <div className="page-shell course-detail">
      <TopBar />
      <div className="page-content narrow"><p className="dash-empty">Course not found.</p></div>
    </div>
  );

  const canView = enrolled || user?.role !== 'STUDENT';

  return (
    <div className="page-shell course-detail">
      <TopBar />
      <div className="course-detail-content">
        <div className="course-nav-bar">
          <button className="btn-back" onClick={handleBackClick}>
            ← Back to Dashboard
          </button>
        </div>

        <div className="course-hero-header">
          <span className="course-category">{course.category || 'General'}</span>
          <h1 className="course-detail-title">{course.title}</h1>
          <p className="course-instructor">Taught by <strong>{course.instructor?.name || 'Faculty'}</strong></p>
          <p className="course-desc-full">{course.description}</p>

          {user?.role === 'STUDENT' && !enrolled && (
            <div className="enroll-box">
              {enrollError && <p className="form-error">{enrollError}</p>}
              <div className="enroll-inputs">
                <input
                  type="password"
                  placeholder="Enrollment password (if required)"
                  value={enrollPasswordInput}
                  onChange={(e) => setEnrollPasswordInput(e.target.value)}
                  className="enroll-pwd-input"
                />
                <button className="btn-solid" onClick={handleEnroll} disabled={enrolling}>
                  {enrolling ? 'Enrolling...' : 'Enroll in this course'}
                </button>
              </div>
            </div>
          )}

          {user?.role === 'STUDENT' && enrolled && (
            <div className="enrolled-badge-box">
              <span className="enrolled-status-pill">✓ Enrolled in this course</span>
            </div>
          )}
        </div>

        {user?.role === 'STUDENT' && enrolled && (
          <div className="progress-summary-card">
            <div className="progress-header-row">
              <span className="progress-title">Your Course Progress</span>
              <span className="progress-label">{Math.round(progressPct)}% complete</span>
            </div>
            <div className="progress-bar-track">
              <div className="progress-bar-fill" style={{ width: `${progressPct}%` }} />
            </div>

            {progressPct >= 100 && (
              <div className="certificate-action-row">
                {certificate ? (
                  <button
                    type="button"
                    onClick={handleDownloadCertificate}
                    disabled={downloadingCert}
                    className="btn-solid btn-cert-download"
                  >
                    {downloadingCert ? 'Downloading...' : 'Download Official Certificate'}
                  </button>
                ) : course.lessonsFinalized ? (
                  <>
                    {certError && <p className="form-error">{certError}</p>}
                    <button
                      className="btn-solid"
                      onClick={handleGetCertificate}
                      disabled={issuingCert}
                    >
                      {issuingCert ? 'Issuing...' : 'Claim Your Certificate'}
                    </button>
                  </>
                ) : (
                  <p className="cert-pending-notice">
                    Course content is awaiting instructor finalization before certificate generation is unlocked.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {announcements.length > 0 && (
          <div className="course-announcements-box">
            <h4 className="announcement-title">Announcements</h4>
            {announcements.map((a) => (
              <div key={a.id} className="announcement-item">
                <p className="lesson-text">{a.message}</p>
                <span className="announcement-date">
                  {new Date(a.createdAt).toLocaleDateString()}
                </span>
              </div>
            ))}
          </div>
        )}

      <h2 className="lessons-heading">Lessons</h2>
      {course.lessons && course.lessons.length > 0 ? (
        <div className="lesson-list">
          {course.lessons.map((l: any, idx: number) => {
            const isOpen = openLessonId === l.id;
            const embedUrl = l.videoUrl ? getEmbedUrl(l.videoUrl) : null;
            const quiz = quizzesByLesson[l.id];

            return (
              <div className={`lesson-item-detail ${isOpen ? 'open' : ''}`} key={l.id}>
                <button
                  className="lesson-item-header"
                  onClick={() => canView && setOpenLessonId(isOpen ? null : l.id)}
                >
                  <span className="lesson-num">{String(idx + 1).padStart(2, '0')}</span>
                  <div className="lesson-header-title-box">
                    <h3>{l.title}</h3>
                  </div>
                  <div className="lesson-header-badges">
                    {completedLessonIds.has(l.id) && <span className="lesson-done-tag">✓ Done</span>}
                    {quiz && <span className="lesson-quiz-tag">📝 Quiz</span>}
                    {!canView && <span className="lesson-locked">🔒 Locked</span>}
                    <span className="lesson-accordion-arrow">{isOpen ? '▲' : '▼'}</span>
                  </div>
                </button>

                {isOpen && canView && (
                  <div className="lesson-content-panel">
                    <div className="lesson-text-wrap">
                      <div className="lesson-formatted">
                        {formatLessonBlocks(l.content).map((block, idx) => (
                          <p
                            key={idx}
                            className={block.type === 'list-item' ? 'lesson-block lesson-list-item' : 'lesson-block'}
                          >
                            {block.text}
                          </p>
                        ))}
                      </div>
                    </div>

                    <div className="lesson-actions-strip">
                      <button
                        className="btn-ai-generate"
                        onClick={() => handleSummarize(l.id)}
                        disabled={summarizingId === l.id}
                      >
                        {summarizingId === l.id ? 'Summarizing...' : summaries[l.id] ? 'Regenerate summary' : 'Summarize with AI'}
                      </button>

                      {l.fileUrl && (
                        <a
                          href={l.fileUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="file-download-link"
                        >
                          📎 Download {l.fileName || 'attachment'}
                        </a>
                      )}

                      {user?.role === 'STUDENT' && enrolled && (
                        <button
                          className={completedLessonIds.has(l.id) ? 'btn-complete done' : 'btn-complete'}
                          onClick={() => handleToggleComplete(l.id)}
                          disabled={markingId === l.id}
                        >
                          {markingId === l.id
                            ? 'Updating...'
                            : completedLessonIds.has(l.id)
                            ? '✓ Completed'
                            : 'Mark as complete'}
                        </button>
                      )}
                    </div>

                    {summaryError && summarizingId === null && !summaries[l.id] && (
                      <p className="form-error">{summaryError}</p>
                    )}

                    {summaries[l.id] && (
                      <div className="ai-summary-box">
                        <p className="ai-summary-label">AI Summary</p>
                        <p className="ai-summary-text">{summaries[l.id]}</p>
                      </div>
                    )}

                    {l.videoUrl && (
                      embedUrl ? (
                        <div className="video-embed-wrap">
                          <iframe
                            src={embedUrl}
                            title={l.title}
                            allowFullScreen
                          />
                        </div>
                      ) : (
                        <a href={l.videoUrl} target="_blank" rel="noreferrer" className="video-link">
                          ▶ Watch video
                        </a>
                      )
                    )}

                    {quiz && (
                      <div className="quiz-panel">
                        <h4 className="quiz-panel-title">{quiz.title}</h4>
                        {quiz.deadline && (
                          <p style={{ fontSize: '12px', color: 'var(--text-muted)', margin: '0 0 12px' }}>
                            Deadline: {new Date(quiz.deadline).toLocaleString()}
                          </p>
                        )}

                        {(() => {
                          const isPastDeadline = quiz.deadline && new Date() > new Date(quiz.deadline);
                          const alreadyAttempted = quizSubmissions[quiz.id] || quizResult[quiz.id];

                          if (user?.role !== 'STUDENT') {
                            return <p className="dash-empty">Quiz preview (instructor view).</p>;
                          }
                          if (!enrolled) {
                            return <p className="dash-empty">Enroll to take this quiz.</p>;
                          }
                          if (isPastDeadline && !alreadyAttempted) {
                            return <p className="dash-empty">The deadline for this quiz has expired. You can no longer take it.</p>;
                          }
                          if (!quizStarted[quiz.id] && !alreadyAttempted) {
                            return (
                              <div>
                                <p className="dash-empty" style={{ marginBottom: '12px' }}>
                                  Once you start, you must submit to receive a score. Leaving before submitting will result in a score of 0.
                                </p>
                                <button className="btn-solid" onClick={() => setConfirmingStart(quiz.id)}>
                                  Start quiz
                                </button>
                                {confirmingStart === quiz.id && (
                                  <div className="quiz-confirm-box">
                                    <p>Are you sure you want to start? You cannot exit without forfeiting.</p>
                                    <div style={{ display: 'flex', gap: '10px', marginTop: '10px' }}>
                                      <button className="btn-solid" onClick={() => handleConfirmStart(quiz.id)}>
                                        Yes, start now
                                      </button>
                                      <button className="btn-outline-small" onClick={() => setConfirmingStart(null)}>
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          }
                          return null;
                        })()}

                        {user?.role === 'STUDENT' && enrolled && quizSubmissions[quiz.id] ? (
                          <div className="quiz-result">
                            <p>You scored <strong>{Math.round(quizSubmissions[quiz.id]!.score)}%</strong> on this quiz.</p>
                            <button className="btn-outline-small" onClick={() => handleToggleReview(quiz.id)}>
                              {showingReviewFor === quiz.id ? 'Hide review' : 'Review answers'}
                            </button>
                            {showingReviewFor === quiz.id && quizReviews[quiz.id] && (
                              <div className="quiz-review">
                                {quizReviews[quiz.id].map((r, rIdx) => (
                                  <div className={r.isCorrect ? 'review-item correct' : 'review-item incorrect'} key={r.id}>
                                    <p className="review-question">{rIdx + 1}. {r.text} ({r.marks} mark{r.marks !== 1 ? 's' : ''})</p>
                                    <p className="review-answer">
                                      Your answer: <strong>{r.studentAnswer || '(no answer)'}</strong>
                                    </p>
                                    {!r.isCorrect && (
                                      <p className="review-correct">
                                        Correct answer: <strong>{r.correctAnswer}</strong>
                                      </p>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ) : quizResult[quiz.id] ? (
                          <div className="quiz-result">
                            <p>
                              You got <strong>{quizResult[quiz.id].correctCount}/{quizResult[quiz.id].total}</strong> correct
                              ({Math.round(quizResult[quiz.id].score)}%).
                            </p>
                            <button className="btn-outline-small" onClick={() => handleToggleReview(quiz.id)}>
                              {showingReviewFor === quiz.id ? 'Hide review' : 'Review answers'}
                            </button>
                            {showingReviewFor === quiz.id && quizReviews[quiz.id] && (
                              <div className="quiz-review">
                                {quizReviews[quiz.id].map((r, rIdx) => (
                                  <div className={r.isCorrect ? 'review-item correct' : 'review-item incorrect'} key={r.id}>
                                    <p className="review-question">{rIdx + 1}. {r.text} ({r.marks} mark{r.marks !== 1 ? 's' : ''})</p>
                                    <p className="review-answer">
                                      Your answer: <strong>{r.studentAnswer || '(no answer)'}</strong>
                                    </p>
                                    {!r.isCorrect && (
                                      <p className="review-correct">
                                        Correct answer: <strong>{r.correctAnswer}</strong>
                                      </p>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ) : quizStarted[quiz.id] ? (
                          <div className="quiz-form">
                            {quiz.questions.map((q, qIdx) => (
                              <div className="quiz-question-view" key={q.id}>
                                <p className="quiz-question-text">
                                  {qIdx + 1}. {q.text} <span style={{ color: 'var(--text-muted)', fontSize: '11px' }}>({q.marks} mark{q.marks !== 1 ? 's' : ''})</span>
                                </p>
                                {q.type === 'MCQ' && q.options ? (
                                  <div className="quiz-options-list">
                                    {q.options.map((opt, optIdx) => (
                                      <label className="quiz-option-label" key={optIdx}>
                                        <input
                                          type="radio"
                                          name={`q-${q.id}`}
                                          value={opt}
                                          checked={quizAnswers[quiz.id]?.[q.id!] === opt}
                                          onChange={() => handleAnswerChange(quiz.id, q.id!, opt)}
                                        />
                                        {opt}
                                      </label>
                                    ))}
                                  </div>
                                ) : (
                                  <input
                                    className="quiz-short-answer"
                                    placeholder="Your answer"
                                    value={quizAnswers[quiz.id]?.[q.id!] || ''}
                                    onChange={(e) => handleAnswerChange(quiz.id, q.id!, e.target.value)}
                                  />
                                )}
                              </div>
                            ))}
                            <button
                              className="btn-solid"
                              onClick={() => handleSubmitQuiz(quiz.id)}
                              disabled={submittingQuiz === quiz.id}
                            >
                              {submittingQuiz === quiz.id ? 'Submitting...' : 'Submit quiz'}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <EmptyState icon="lesson" title="No lessons published yet" subtitle="Check back soon - your instructor is still building this course." />
      )}

      {assignments.length > 0 && (
        <>
          <h2 className="lessons-heading" style={{ marginTop: '40px' }}>Assignments</h2>
          <div className="lesson-list">
            {assignments.map((a) => {
              const mySub = mySubmissions[a.id];
              return (
                <div className="lesson-item-detail" key={a.id} style={{ padding: '18px 20px' }}>
                  <h3 style={{ fontFamily: 'var(--font-display)', fontSize: '16px', margin: '0 0 8px', color: 'var(--text-primary)' }}>
                    {a.title}
                  </h3>
                  <p className="lesson-text">{a.description}</p>
                  {a.dueDate && (
                    <p style={{ fontSize: '12.5px', color: 'var(--text-muted)', margin: '8px 0' }}>
                      Due {new Date(a.dueDate).toLocaleDateString()}
                    </p>
                  )}

                  {user?.role === 'STUDENT' && canView && (
                    mySub ? (
                      <div style={{ marginTop: '10px' }}>
                        <span className="file-download-link">
                          Submitted: {mySub.fileName}
                        </span>
                        {mySub.grade != null && (
                          <p style={{ fontSize: '13px', color: 'var(--accent-lumen)', marginTop: '8px' }}>
                            Grade: {mySub.grade}%
                          </p>
                        )}
                        {mySub.feedback && (
                          <p style={{ fontSize: '13px', color: 'var(--text-muted)', marginTop: '4px' }}>
                            Feedback: {mySub.feedback}
                          </p>
                        )}
                      </div>
                    ) : (
                      <label className="file-input-label" style={{ marginTop: '10px' }}>
                        {uploadingFor === a.id ? 'Uploading...' : 'Upload your submission'}
                        <input
                          type="file"
                          disabled={uploadingFor === a.id}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) handleSubmitAssignment(a.id, f);
                          }}
                        />
                      </label>
                    )
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}

      <div className="reviews-section-header">
        <h2 className="lessons-heading" style={{ margin: 0 }}>
          Reviews {reviews.length > 0 && <StarRating rating={avgRating} size={16} />}
        </h2>

        {user?.role === 'STUDENT' && enrolled && progressPct >= 100 && !myReview && !isAddingReview && (
          <button
            className="btn-ghost"
            onClick={() => {
              setReviewRating(5);
              setReviewComment('');
              setIsAddingReview(true);
            }}
          >
            ★ Write a review
          </button>
        )}
      </div>

      {/* New Review Composer Card (only shown on demand when student clicks 'Write a review') */}
      {user?.role === 'STUDENT' && enrolled && progressPct >= 100 && !myReview && isAddingReview && (
        <div className="review-composer-card">
          <div className="composer-header">
            <h4>Share your feedback</h4>
            <button
              className="btn-ghost"
              style={{ padding: '4px 10px', fontSize: '12px' }}
              onClick={() => setIsAddingReview(false)}
            >
              ✕ Cancel
            </button>
          </div>

          <div className="star-picker-row">
            <span className="star-picker-label">Rating:</span>
            <div className="star-picker">
              {[1, 2, 3, 4, 5].map((i) => (
                <span
                  key={i}
                  className={`star-choice ${i <= reviewRating ? 'active' : ''}`}
                  onClick={() => setReviewRating(i)}
                  title={`${i} star${i > 1 ? 's' : ''}`}
                >
                  ★
                </span>
              ))}
            </div>
            {reviewRating > 0 && (
              <span className="rating-num-label">{reviewRating} / 5 stars</span>
            )}
          </div>

          <textarea
            className="review-textarea"
            placeholder="Share your experience with this course, what you learned, or how it helped you (optional)..."
            value={reviewComment}
            onChange={(e) => setReviewComment(e.target.value)}
            rows={3}
          />

          <div className="review-action-row">
            <button
              className="btn-solid"
              onClick={handleSubmitReview}
              disabled={submittingReview || reviewRating === 0}
            >
              {submittingReview ? 'Submitting...' : 'Post review'}
            </button>
            <button
              className="btn-ghost"
              onClick={() => setIsAddingReview(false)}
              disabled={submittingReview}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Student's Existing Review Card with Edit & Delete Actions */}
      {user?.role === 'STUDENT' && enrolled && myReview && (
        <div className="my-review-card">
          <div className="my-review-header">
            <div className="my-review-badge-group">
              <span className="your-review-pill">Your Review</span>
              <StarRating rating={myReview.rating} size={15} />
              <span className="review-date-text">
                {new Date(myReview.createdAt).toLocaleDateString(undefined, {
                  year: 'numeric',
                  month: 'short',
                  day: 'numeric',
                })}
              </span>
            </div>

            {!isEditingReview && (
              <div className="my-review-actions">
                <button
                  className="btn-ghost"
                  style={{ padding: '6px 12px', fontSize: '12.5px' }}
                  onClick={() => {
                    setReviewRating(myReview.rating);
                    setReviewComment(myReview.comment || '');
                    setIsEditingReview(true);
                  }}
                >
                  ✏️ Edit
                </button>
                <button
                  className="btn-ghost btn-delete-review"
                  style={{ padding: '6px 12px', fontSize: '12.5px' }}
                  onClick={handleDeleteReview}
                  disabled={deletingReview}
                >
                  {deletingReview ? 'Deleting...' : '🗑️ Delete'}
                </button>
              </div>
            )}
          </div>

          {!isEditingReview ? (
            <p className="my-review-comment">
              {myReview.comment || <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>No written feedback provided.</span>}
            </p>
          ) : (
            <div className="review-edit-form">
              <div className="star-picker-row">
                <span className="star-picker-label">Rating:</span>
                <div className="star-picker">
                  {[1, 2, 3, 4, 5].map((i) => (
                    <span
                      key={i}
                      className={`star-choice ${i <= reviewRating ? 'active' : ''}`}
                      onClick={() => setReviewRating(i)}
                      title={`${i} star${i > 1 ? 's' : ''}`}
                    >
                      ★
                    </span>
                  ))}
                </div>
                {reviewRating > 0 && (
                  <span className="rating-num-label">{reviewRating} / 5 stars</span>
                )}
              </div>

              <textarea
                className="review-textarea"
                placeholder="Update your feedback about this course..."
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                rows={3}
              />

              <div className="review-action-row">
                <button
                  className="btn-solid"
                  onClick={handleSubmitReview}
                  disabled={submittingReview || reviewRating === 0}
                >
                  {submittingReview ? 'Saving changes...' : 'Save changes'}
                </button>
                <button
                  className="btn-ghost"
                  onClick={() => {
                    setIsEditingReview(false);
                    setReviewRating(myReview.rating);
                    setReviewComment(myReview.comment || '');
                  }}
                  disabled={submittingReview}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Other Reviews or All Reviews */}
      {(() => {
        const otherReviews = myReview ? reviews.filter((r) => r.id !== myReview.id) : reviews;
        if (otherReviews.length === 0 && !myReview) {
          return (
            <EmptyState
              icon="inbox"
              title="No reviews yet"
              subtitle="Be the first to share your experience with this course."
            />
          );
        }

        if (otherReviews.length === 0 && myReview) {
          return null;
        }

        return (
          <div className="lesson-list">
            {otherReviews.map((r) => (
              <div className="lesson-item-detail" key={r.id} style={{ padding: '16px 20px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                  <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                    {r.student.name}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <StarRating rating={r.rating} />
                    <span className="review-date-text" style={{ fontSize: '11px' }}>
                      {new Date(r.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                </div>
                {r.comment && <p className="lesson-text">{r.comment}</p>}
              </div>
            ))}
          </div>
        );
      })()}

      {courseId && (enrolled || user?.role !== 'STUDENT') && (
        <StudyAssistant courseId={courseId} />
      )}
      </div>
    </div>
  );
};

export default CourseDetail;