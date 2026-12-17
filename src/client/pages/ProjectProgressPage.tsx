import { Link } from 'react-router-dom';
import type { ProjectProgressSnapshot, ProjectProgressWorkstream } from '../../shared/project-progress';
import { formatJalaliDate, formatNumber } from '../lib/format';
import { useApi } from '../lib/useApi';
import { Alert, ErrorState, Loading, PageHeader } from '../components/ui';

function ProgressMeter({ item }: { item: ProjectProgressWorkstream }) {
  if (item.percent === null) {
    return <div className="project-progress__meter-note">{item.completion}</div>;
  }

  return (
    <div className="project-progress__meter-row">
      <div
        className="project-progress__meter"
        role="progressbar"
        aria-label={`پیشرفت ${item.title}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={item.percent}
        aria-valuetext={`${formatNumber(item.percent)} درصد`}
      >
        <span className="project-progress__meter-fill" style={{ width: `${item.percent}%` }} />
      </div>
      <span className="project-progress__meter-value">{formatNumber(item.percent)}٪</span>
      <span className="tiny muted">{item.completion}</span>
    </div>
  );
}

export default function ProjectProgressPage() {
  const { data, loading, error, reload } = useApi<ProjectProgressSnapshot>('/project-progress');

  if (loading) return <Loading label="در حال دریافت وضعیت پروژه…" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (!data) return null;

  return (
    <>
      <PageHeader
        title="پیشرفت پروژه · نمایش موقت"
        subtitle={`آخرین به‌روزرسانی: ${formatJalaliDate(data.updatedAt)} — نسخهٔ tracker ${data.trackerVersion}`}
        actions={
          <Link to="/access" className="btn btn--sm">
            پنل مالک
          </Link>
        }
      />

      <Alert kind="info" title="گزارش داخلی حساب اصلی">
        {data.scopeNote} این نمای موقت با هر تصمیم یا تغییر معنادار پروژه به‌روزرسانی می‌شود؛ درصد هر فاز و مدل مستقل است.
      </Alert>

      <section className="project-progress__summary card" aria-labelledby="project-progress-summary-title">
        <div>
          <div className="project-progress__eyebrow">جمع‌بندی کل پروژه</div>
          <h2 id="project-progress-summary-title">درصد کل فعلاً محاسبه نمی‌شود</h2>
        </div>
        <p className="muted mb-0">{data.totalMessage}</p>
      </section>

      <section aria-labelledby="project-progress-workstreams-title">
        <div className="project-progress__section-heading">
          <h2 id="project-progress-workstreams-title">فازها و خروجی‌ها</h2>
          <span className="tiny muted">هر ردیف درصد مستقل دارد</span>
        </div>
        <div className="grid grid--2">
          {data.workstreams.map((item) => (
            <article className="card project-progress__card" key={item.id}>
              <div className="project-progress__card-header">
                <div>
                  <span className="project-progress__id">{item.id}</span>
                  <h3>{item.title}</h3>
                </div>
                {item.percent === null ? (
                  <span className="badge badge--info">بدون تجمیع</span>
                ) : (
                  <strong className="project-progress__percent">{formatNumber(item.percent)}٪</strong>
                )}
              </div>
              <ProgressMeter item={item} />
              <p className="project-progress__status">{item.status}</p>
              <p>{item.details}</p>
              <div className="project-progress__next-step">
                <strong>گام بعدی:</strong> {item.nextStep}
              </div>
            </article>
          ))}
        </div>
      </section>

      <section aria-labelledby="project-progress-models-title">
        <div className="project-progress__section-heading">
          <h2 id="project-progress-models-title">پیشرفت مستقل مدل‌ها</h2>
          <span className="tiny muted">فهرست فعلی موقت است؛ مقصد هر مدل جداگانه تعیین می‌شود</span>
        </div>
        <div className="table-wrap project-progress__table-wrap">
          <table className="data project-progress__table">
            <thead>
              <tr>
                <th>مدل</th>
                <th>پیشرفت</th>
                <th>وضعیت</th>
                <th>خروجی هدف</th>
                <th>مانع / کار باز</th>
              </tr>
            </thead>
            <tbody>
              {data.models.map((model) => (
                <tr key={model.name}>
                  <td><strong>{model.name}</strong></td>
                  <td className="num">
                    <strong>{formatNumber(model.percent)}٪</strong>
                    <div className="tiny muted">{model.completion}</div>
                  </td>
                  <td>{model.status}</td>
                  <td>{model.target}</td>
                  <td>{model.blocker}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="project-progress-changes-title">
        <div className="project-progress__section-heading">
          <h2 id="project-progress-changes-title">تاریخچهٔ تغییرات و درصدها</h2>
          <span className="tiny muted">توضیح هر تصمیم همراه snapshot درصدها</span>
        </div>
        {data.changes.map((change) => (
          <article className="card project-progress__change" key={change.id}>
            <div className="project-progress__change-header">
              <div>
                <h3>{change.title}</h3>
                <time className="tiny muted" dateTime={change.date}>{formatJalaliDate(change.date)}</time>
              </div>
              <span className="badge badge--info">ثبت تغییر</span>
            </div>
            <p>{change.description}</p>
            <ul className="project-progress__snapshot">
              {change.progressSnapshot.map((item) => <li key={item}>{item}</li>)}
            </ul>
          </article>
        ))}
      </section>

      <section className="card" aria-labelledby="project-progress-open-title">
        <h2 id="project-progress-open-title" className="card__title">موارد باز و موانع</h2>
        <ul className="project-progress__open-items">
          {data.openItems.map((item) => <li key={item}>{item}</li>)}
        </ul>
      </section>

      <p className="tiny muted">
        این snapshot مدیریتی است، نه تأیید کارفرما یا گزارش خودکار build. برای تغییر پروژه، وضعیت همین صفحه و فایل PROJECT-TRACKER.md باید با هم به‌روز شوند.
      </p>
    </>
  );
}
