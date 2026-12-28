'use client';

import { useState, type CSSProperties } from 'react';
import { useSearchParams } from 'next/navigation';
import { apiRequest, describeApiError } from '@/lib/api-client';
import { DataTable, FilterBar, Pagination, type DataTableColumn } from '@/components/data';
import { PageHead } from '@/components/overview/OverviewState';
import { ActionDialog, FormDialog, PeopleTabs, resolveTab, usePermissions } from '@/components/people/PeopleUi';
import { ContentCard, ContentStatusBadge, money, when } from './ContentUi';
import {
  totalOf,
  useMixhiveAction,
  useMixhiveList,
  type ActionState,
  type CertificateItem,
  type CourseItem,
  type EnrollmentItem,
  type QuizAttemptItem,
  type VerifyCertificateResult,
} from './MixhiveUi';

const TABS = [
  { key: 'courses', label: 'Courses' },
  { key: 'enrolments', label: 'Enrolments' },
  { key: 'quiz-attempts', label: 'Quiz Attempts' },
  { key: 'certificates', label: 'Certificates' },
] as const;

const COURSE_STATUSES = ['draft', 'published', 'archived'];
const COURSE_LEVELS = ['beginner', 'intermediate', 'advanced'];

export default function MixhiveAcademy() {
  const searchParams = useSearchParams();
  const activeTab = resolveTab(TABS, searchParams.get('tab'));
  const { can } = usePermissions();
  const canManage = can('content.mixhive.manage');
  const actionMutation = useMixhiveAction();

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [searchDraft, setSearchDraft] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [action, setAction] = useState<ActionState | null>(null);
  const [courseOpen, setCourseOpen] = useState(false);
  const [courseEdit, setCourseEdit] = useState<CourseItem | null>(null);
  const [lessonCourse, setLessonCourse] = useState<CourseItem | null>(null);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [verifyResult, setVerifyResult] = useState<VerifyCertificateResult | null>(null);

  const coursesQuery = useMixhiveList<CourseItem>('/mixhive/academy/courses', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter || undefined },
    enabled: activeTab === 'courses',
  });
  const enrolmentsQuery = useMixhiveList<EnrollmentItem>('/mixhive/academy/enrolments', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter || undefined },
    enabled: activeTab === 'enrolments',
  });
  const attemptsQuery = useMixhiveList<QuizAttemptItem>('/mixhive/academy/quiz-attempts', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter || undefined },
    enabled: activeTab === 'quiz-attempts',
  });
  const certificatesQuery = useMixhiveList<CertificateItem>('/mixhive/academy/certificates', {
    page,
    pageSize,
    search,
    filters: { status: statusFilter || undefined },
    enabled: activeTab === 'certificates',
  });

  const courseColumns: DataTableColumn<CourseItem>[] = [
    {
      key: 'title',
      header: 'Course',
      render: (row) => (
        <span className="ov-table-main">
          <strong>{row.title}</strong>
          <small className="ct-mono">{row.slug} · {row.level}</small>
        </span>
      ),
    },
    { key: 'lessonsCount', header: 'Lessons', align: 'right' },
    { key: 'priceMinor', header: 'Price', align: 'right', render: (row) => money(row.priceMinor, row.currency) },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'createdAt', header: 'Created', render: (row) => when(row.createdAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: CourseItem) => (
              <span className="ct-row-actions">
                <button type="button" className="console-btn console-btn-secondary" onClick={() => setCourseEdit(row)}>
                  Edit
                </button>
                <button type="button" className="console-btn console-btn-secondary" onClick={() => setLessonCourse(row)}>
                  Add lesson
                </button>
                {row.status !== 'published' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-primary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/academy/courses/${row.id}/publish`,
                        title: `Publish ${row.title}`,
                        description: 'The course becomes visible in Mixhive Academy. At least one lesson must be published.',
                        confirmLabel: 'Publish course',
                        body: {},
                      })
                    }
                  >
                    Publish
                  </button>
                ) : null}
                {row.status !== 'archived' ? (
                  <button
                    type="button"
                    className="console-btn console-btn-secondary"
                    onClick={() =>
                      setAction({
                        url: `/mixhive/academy/courses/${row.id}/archive`,
                        title: `Archive ${row.title}`,
                        description: 'Archived courses are hidden from new enrolments.',
                        confirmLabel: 'Archive course',
                        tone: 'danger',
                        body: {},
                      })
                    }
                  >
                    Archive
                  </button>
                ) : null}
              </span>
            ),
          },
        ]
      : []),
  ];

  const certificateColumns: DataTableColumn<CertificateItem>[] = [
    {
      key: 'code',
      header: 'Certificate',
      render: (row) => (
        <span className="ov-table-main">
          <strong className="ct-mono">{row.code}</strong>
          <small>{row.courseTitle}</small>
        </span>
      ),
    },
    { key: 'userName', header: 'Learner', render: (row) => `${row.userName} (${row.userEmail || '—'})` },
    { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
    { key: 'issuedAt', header: 'Issued', render: (row) => when(row.issuedAt) },
    ...(canManage
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (row: CertificateItem) =>
              row.status === 'valid' ? (
                <button
                  type="button"
                  className="console-btn console-btn-secondary"
                  onClick={() =>
                    setAction({
                      url: `/mixhive/academy/certificates/${row.id}/retake`,
                      title: `Reset certificate ${row.code}`,
                      description: 'The certificate is revoked and the enrolment resets to in progress for a retake.',
                      confirmLabel: 'Reset for retake',
                      tone: 'danger',
                      body: {},
                    })
                  }
                >
                  Retake
                </button>
              ) : (
                <span className="ct-pill">Revoked</span>
              ),
          },
        ]
      : []),
  ];

  const showFilters = true;
  const statusOptions =
    activeTab === 'courses'
      ? COURSE_STATUSES
      : activeTab === 'enrolments'
        ? ['enrolled', 'in_progress', 'completed']
        : activeTab === 'quiz-attempts'
          ? ['passed', 'failed']
          : ['valid', 'revoked'];
  return (
    <div className="console-page" style={{ '--module-accent': '#0b815a' } as CSSProperties}>
      <PageHead
        eyebrow="Mixhive"
        title="Academy"
        subtitle="DJ courses, lessons, enrolments, quiz attempts and certificate verification."
        actions={
          <>
            {canManage && activeTab === 'courses' ? (
              <button type="button" className="console-btn console-btn-primary" onClick={() => setCourseOpen(true)}>
                New course
              </button>
            ) : null}
            {activeTab === 'certificates' ? (
              <button type="button" className="console-btn console-btn-secondary" onClick={() => setVerifyOpen(true)}>
                Verify certificate
              </button>
            ) : null}
          </>
        }
      />
      <PeopleTabs basePath="/content/mixhive/academy" tabs={TABS} />

      {showFilters ? (
        <FilterBar
          onSubmit={() => {
            setSearch(searchDraft);
            setPage(1);
          }}
          onReset={() => {
            setSearchDraft('');
            setSearch('');
            setStatusFilter('');
            setPage(1);
          }}
        >
          <label className="ct-field"><span>Search</span><input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Course, learner, quiz or certificate code" /></label>
          <label className="ct-field">
            <span>Status</span>
            <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="">All statuses</option>
              {statusOptions.map((status) => (
                <option key={status} value={status}>{status.replace(/_/g, ' ')}</option>
              ))}
            </select>
          </label>
        </FilterBar>
      ) : null}

      {activeTab === 'courses' ? (
        <>
          <DataTable
            columns={courseColumns}
            rows={coursesQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={coursesQuery.isLoading || coursesQuery.isFetching}
            error={coursesQuery.isError ? describeApiError(coursesQuery.error) : null}
            onRetry={() => void coursesQuery.refetch()}
            emptyTitle="No courses"
            caption="Academy courses"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(coursesQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="courses" />
        </>
      ) : null}

      {activeTab === 'enrolments' ? (
        <>
          <DataTable
            columns={[
              { key: 'courseTitle', header: 'Course' },
              { key: 'userName', header: 'Learner', render: (row) => <span className="ov-table-main"><strong>{row.userName}</strong><small>{row.userEmail ?? '—'}</small></span> },
              { key: 'status', header: 'Status', render: (row) => <ContentStatusBadge status={row.status} /> },
              { key: 'progressPercent', header: 'Progress', align: 'right', render: (row) => `${row.progressPercent}%` },
              { key: 'completedAt', header: 'Completed', render: (row) => when(row.completedAt) },
              { key: 'createdAt', header: 'Enrolled', render: (row) => when(row.createdAt) },
            ]}
            rows={enrolmentsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={enrolmentsQuery.isLoading || enrolmentsQuery.isFetching}
            error={enrolmentsQuery.isError ? describeApiError(enrolmentsQuery.error) : null}
            onRetry={() => void enrolmentsQuery.refetch()}
            emptyTitle="No enrolments"
            caption="Academy enrolments"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(enrolmentsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="enrolments" />
        </>
      ) : null}

      {activeTab === 'quiz-attempts' ? (
        <>
          <DataTable
            columns={[
              {
                key: 'quizTitle',
                header: 'Quiz attempt',
                render: (row) => (
                  <span className="ov-table-main">
                    <strong>{row.quizTitle}</strong>
                    <small>{row.courseTitle} · {row.userName}</small>
                  </span>
                ),
              },
              { key: 'scorePercent', header: 'Score', align: 'right', render: (row) => `${row.scorePercent}%` },
              { key: 'passed', header: 'Result', render: (row) => <ContentStatusBadge status={row.passed ? 'published' : 'rejected'} /> },
              { key: 'attemptedAt', header: 'Attempted', render: (row) => when(row.attemptedAt) },
            ]}
            rows={attemptsQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={attemptsQuery.isLoading || attemptsQuery.isFetching}
            error={attemptsQuery.isError ? describeApiError(attemptsQuery.error) : null}
            onRetry={() => void attemptsQuery.refetch()}
            emptyTitle="No quiz attempts"
            caption="Academy quiz attempts"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(attemptsQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="attempts" />
        </>
      ) : null}

      {activeTab === 'certificates' ? (
        <>
          {verifyResult ? (
            <div style={{ marginBottom: 12 }}>
              <ContentCard title="Verification result" subtitle={verifyResult.valid ? 'Certificate is valid' : 'Certificate was not found or is not valid'}>
                {verifyResult.certificate ? (
                  <div className="ct-kv">
                    <div><span>Code</span><strong className="ct-mono">{verifyResult.certificate.code}</strong></div>
                    <div><span>Learner</span><strong>{verifyResult.certificate.userName}</strong></div>
                    <div><span>Course</span><strong>{verifyResult.certificate.courseTitle}</strong></div>
                    <div><span>Status</span><strong><ContentStatusBadge status={verifyResult.certificate.status} /></strong></div>
                  </div>
                ) : (
                  <p className="ct-empty">No certificate matches this code.</p>
                )}
              </ContentCard>
            </div>
          ) : null}
          <DataTable
            columns={certificateColumns}
            rows={certificatesQuery.data?.items ?? []}
            rowKey={(row) => row.id}
            loading={certificatesQuery.isLoading || certificatesQuery.isFetching}
            error={certificatesQuery.isError ? describeApiError(certificatesQuery.error) : null}
            onRetry={() => void certificatesQuery.refetch()}
            emptyTitle="No certificates"
            caption="Academy certificates"
          />
          <Pagination page={page} pageSize={pageSize} total={totalOf(certificatesQuery.data?.meta)} onPageChange={setPage} onPageSizeChange={setPageSize} itemLabel="certificates" />
        </>
      ) : null}

      <ActionDialog
        open={Boolean(action)}
        title={action?.title ?? ''}
        description={action?.description}
        confirmLabel={action?.confirmLabel}
        tone={action?.tone}
        requireStepUp={Boolean(action?.stepUp)}
        onClose={() => setAction(null)}
        onConfirm={async ({ reason, stepUpToken }) => {
          if (!action) return;
          await actionMutation.mutateAsync({
            url: action.url,
            method: action.method ?? 'POST',
            body: { ...(action.body ?? {}), reason: reason ?? 'Action from console' },
            stepUpToken,
          });
          setAction(null);
        }}
      />

      <FormDialog
        open={courseOpen}
        title="New academy course"
        description="Courses start as drafts. Add lessons, then publish."
        onClose={() => setCourseOpen(false)}
        onSubmit={async (form) => {
          const slug = String(form.get('slug') ?? '').trim();
          await actionMutation.mutateAsync({
            url: '/mixhive/academy/courses',
            body: {
              title: String(form.get('title') ?? ''),
              ...(slug ? { slug } : {}),
              description: String(form.get('description') ?? '') || undefined,
              level: String(form.get('level') ?? 'beginner'),
              priceMinor: String(form.get('priceMinor') ?? '0'),
              reason: String(form.get('reason') ?? ''),
            },
          });
          setCourseOpen(false);
        }}
      >
        <label className="ct-field"><span>Title</span><input name="title" placeholder="DJ Business Basics" required /></label>
        <label className="ct-field"><span>Slug (optional)</span><input name="slug" placeholder="dj-business-basics" /></label>
        <label className="ct-field"><span>Description</span><textarea name="description" rows={2} /></label>
        <label className="ct-field">
          <span>Level</span>
          <select name="level" defaultValue="beginner">
            {COURSE_LEVELS.map((level) => <option key={level} value={level}>{level}</option>)}
          </select>
        </label>
        <label className="ct-field"><span>Price (minor units)</span><input name="priceMinor" type="number" min={0} defaultValue={500000} required /></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>

      <FormDialog
        open={Boolean(courseEdit)}
        title={courseEdit ? `Edit ${courseEdit.title}` : 'Edit course'}
        description="Update course details."
        onClose={() => setCourseEdit(null)}
        onSubmit={async (form) => {
          if (!courseEdit) return;
          await actionMutation.mutateAsync({
            url: `/mixhive/academy/courses/${courseEdit.id}`,
            method: 'PATCH',
            body: {
              title: String(form.get('title') ?? ''),
              description: String(form.get('description') ?? ''),
              level: String(form.get('level') ?? courseEdit.level),
              priceMinor: String(form.get('priceMinor') ?? courseEdit.priceMinor),
              reason: String(form.get('reason') ?? ''),
            },
          });
          setCourseEdit(null);
        }}
      >
        <label className="ct-field"><span>Title</span><input name="title" defaultValue={courseEdit?.title ?? ''} required /></label>
        <label className="ct-field"><span>Description</span><textarea name="description" rows={2} defaultValue={courseEdit?.description ?? ''} /></label>
        <label className="ct-field">
          <span>Level</span>
          <select name="level" defaultValue={courseEdit?.level ?? 'beginner'}>
            {COURSE_LEVELS.map((level) => <option key={level} value={level}>{level}</option>)}
          </select>
        </label>
        <label className="ct-field"><span>Price (minor units)</span><input name="priceMinor" type="number" min={0} defaultValue={courseEdit?.priceMinor ?? '0'} required /></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>

      <FormDialog
        open={Boolean(lessonCourse)}
        title={lessonCourse ? `Add lesson to ${lessonCourse.title}` : 'Add lesson'}
        description="Published lessons count toward course publishing."
        onClose={() => setLessonCourse(null)}
        onSubmit={async (form) => {
          if (!lessonCourse) return;
          await actionMutation.mutateAsync({
            url: `/mixhive/academy/courses/${lessonCourse.id}/lessons`,
            body: {
              title: String(form.get('title') ?? ''),
              content: String(form.get('content') ?? '') || undefined,
              durationSeconds: Number(form.get('durationSeconds') ?? 600),
              isPublished: form.get('isPublished') === 'on',
              reason: String(form.get('reason') ?? ''),
            },
          });
          setLessonCourse(null);
        }}
      >
        <label className="ct-field"><span>Lesson title</span><input name="title" required /></label>
        <label className="ct-field"><span>Content</span><textarea name="content" rows={3} /></label>
        <label className="ct-field"><span>Duration (seconds)</span><input name="durationSeconds" type="number" min={0} defaultValue={600} required /></label>
        <label className="ct-field"><span><input name="isPublished" type="checkbox" defaultChecked /> Published</span></label>
        <label className="ct-field"><span>Reason</span><textarea name="reason" rows={2} required minLength={2} /></label>
      </FormDialog>

      <FormDialog
        open={verifyOpen}
        title="Verify certificate"
        description="Enter a certificate code to check its status."
        confirmLabel="Verify"
        onClose={() => setVerifyOpen(false)}
        onSubmit={async (form) => {
          const code = String(form.get('code') ?? '').trim();
          const result = await apiRequest<VerifyCertificateResult>('/mixhive/academy/certificates/verify', {
            method: 'POST',
            body: { code },
          });
          setVerifyResult(result);
          setVerifyOpen(false);
        }}
      >
        <label className="ct-field"><span>Certificate code</span><input name="code" placeholder="VH-ACADEMY-SAMPLE-0001" required /></label>
      </FormDialog>
    </div>
  );
}
