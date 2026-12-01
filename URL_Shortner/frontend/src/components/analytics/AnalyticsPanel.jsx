import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import Button from '../ui/Button'
import Card from '../ui/Card'
import Skeleton from '../ui/Skeleton'

const intervals = [
  { value: 'day', label: 'Daily' },
  { value: 'week', label: 'Weekly' },
  { value: 'month', label: 'Monthly' },
  { value: 'year', label: 'Yearly' },
]

const insightPeriods = [
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: '90d', label: '90 days' },
]

export default function AnalyticsPanel({ link, onClose }) {
  const [interval, setInterval] = useState('day')
  const [insightPeriod, setInsightPeriod] = useState('30d')

  const overviewQuery = useQuery({
    queryKey: ['analytics', link._id, 'overview', interval],
    queryFn: async () => (await api(`/api/analytics/${link._id}/overview?interval=${interval}`)).data,
    enabled: Boolean(link?._id),
  })

  const recentQuery = useQuery({
    queryKey: ['analytics', link._id, 'recent'],
    queryFn: async () => (await api(`/api/analytics/${link._id}/recent?limit=12`)).data,
    enabled: Boolean(link?._id),
  })

  const insightsMutation = useMutation({
    mutationFn: async (period) => (
      await api(`/api/analytics/${link._id}/insights`, {
        method: 'POST',
        body: JSON.stringify({ period }),
      })
    ).data,
  })

  const selectInsightPeriod = (period) => {
    setInsightPeriod(period)
    insightsMutation.reset()
  }

  const overview = overviewQuery.data
  const timeline = overview?.timeline || []
  const maxTimeline = Math.max(...timeline.map((point) => point.clicks || 0), 1)

  return (
    <section>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent)]">Analytics</p>
          <h2 className="mt-1 truncate text-lg font-bold text-[var(--text-primary)]">{link.shortUrl}</h2>
          <p className="mt-0.5 truncate text-sm text-[var(--text-muted)]">{link.originalUrl}</p>
        </div>
        <Button variant="secondary" size="sm" onClick={onClose}>
          Back to links
        </Button>
      </div>

      <div className="mb-5 flex rounded-md border border-[var(--border)] bg-[var(--bg-muted)] p-0.5">
        {intervals.map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => setInterval(item.value)}
            className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              interval === item.value
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {overviewQuery.isLoading ? (
        <LoadingState />
      ) : overviewQuery.error ? (
        <ErrorState message={overviewQuery.error.message} />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Total clicks" value={overview.totalClicks} />
            <StatCard label="Unique visitors" value={overview.uniqueVisitors} />
            <StatCard label="Repeat visitors" value={overview.repeatVisitors} />
            <StatCard label="Timeline points" value={timeline.length} />
          </div>

          <Card className="mt-6 p-5">
            <p className="text-sm font-semibold text-[var(--text-primary)]">Click timeline</p>
            {timeline.length === 0 ? (
              <p className="mt-4 text-sm text-[var(--text-muted)]">No clicks recorded for this interval yet.</p>
            ) : (
              <div className="mt-4 flex h-40 items-end gap-1.5">
                {timeline.map((point) => (
                  <div key={point._id} className="flex flex-1 flex-col items-center gap-1.5">
                    <div
                      className="w-full rounded-t bg-[var(--accent)] transition-all"
                      style={{ height: `${Math.max(8, ((point.clicks || 0) / maxTimeline) * 100)}%` }}
                      title={`${point.clicks || 0} clicks`}
                    />
                    <span className="max-w-full truncate text-[10px] text-[var(--text-muted)]">
                      {formatTimelineLabel(point._id, interval)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            <div>
              <Breakdown title="Countries" items={overview.countryStats} />
              <p className="mt-2 px-1 text-xs text-[var(--text-muted)]">Location is available only for clicks received from public IP addresses. Localhost and private-network tests appear as Unknown.</p>
            </div>
            <Breakdown title="Browsers" items={overview.browserStats} />
            <Breakdown title="Devices" items={overview.deviceStats} />
            <Breakdown title="Operating systems" items={overview.osStats} />
          </div>
        </>
      )}

      <AIInsightsCard
        period={insightPeriod}
        onPeriodChange={selectInsightPeriod}
        onAnalyze={() => insightsMutation.mutate(insightPeriod)}
        mutation={insightsMutation}
      />

      <Card className="mt-6 p-5">
        <p className="text-sm font-semibold text-[var(--text-primary)]">Recent clicks</p>
        {recentQuery.isLoading ? (
          <div className="mt-4 space-y-3">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : recentQuery.error ? (
          <p className="mt-4 text-sm text-[var(--danger)]" role="alert">{recentQuery.error.message}</p>
        ) : recentQuery.data?.length === 0 ? (
          <p className="mt-4 text-sm text-[var(--text-muted)]">No recent clicks yet.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] text-left text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <th className="pb-2 pr-4">Device</th>
                  <th className="pb-2 pr-4">Location</th>
                  <th className="hidden pb-2 pr-4 sm:table-cell">Referrer</th>
                  <th className="pb-2 text-right">Time</th>
                </tr>
              </thead>
              <tbody>
                {recentQuery.data.map((click, index) => (
                  <tr key={`${click.timestamp}-${index}`} className="border-b border-[var(--border)] last:border-0">
                    <td className="py-2.5 pr-4">
                      <span className="font-medium text-[var(--text-primary)]">{click.browser}</span>
                      <span className="text-[var(--text-muted)]"> · {click.os} · {click.device}</span>
                    </td>
                    <td className="py-2.5 pr-4 text-[var(--text-secondary)]">
                      {[click.city, click.country].filter(Boolean).join(', ') || 'Unknown'}
                    </td>
                    <td className="hidden max-w-[160px] truncate py-2.5 pr-4 font-mono text-xs text-[var(--text-muted)] sm:table-cell">
                      {click.referrer || '—'}
                    </td>
                    <td className="whitespace-nowrap py-2.5 text-right text-xs text-[var(--text-muted)]">
                      {new Date(click.timestamp).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </section>
  )
}

function AIInsightsCard({ period, onPeriodChange, onAnalyze, mutation }) {
  const insights = mutation.data?.insights
  const isEmptyPeriod = mutation.error?.message === 'No analytics data is available for this period'
  const canRetry = mutation.isError && !isEmptyPeriod

  return (
    <Card className="mt-6 p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-[var(--text-primary)]">AI analytics</p>
          <p className="mt-1 text-sm text-[var(--text-muted)]">Turn this link&apos;s traffic into practical next steps.</p>
        </div>
        <Button
          size="sm"
          onClick={onAnalyze}
          loading={mutation.isPending}
          disabled={mutation.isPending}
        >
          {mutation.isPending ? 'Analyzing…' : canRetry ? 'Retry analysis' : 'Analyze with AI'}
        </Button>
      </div>

      <div className="mt-4 flex rounded-md border border-[var(--border)] bg-[var(--bg-muted)] p-0.5" aria-label="AI analysis period">
        {insightPeriods.map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => onPeriodChange(item.value)}
            disabled={mutation.isPending}
            className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              period === item.value
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm'
                : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {mutation.isPending ? (
        <div className="mt-5 space-y-3" aria-live="polite">
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="mt-4 h-20 w-full" />
        </div>
      ) : isEmptyPeriod ? (
        <p className="mt-5 rounded-md border border-[var(--border)] bg-[var(--bg-muted)] px-4 py-3 text-sm text-[var(--text-muted)]" role="status">
          No clicks were recorded in this period yet. Choose another period or wait for more visits before analyzing.
        </p>
      ) : mutation.isError ? (
        <div className="mt-5 rounded-md border border-[var(--danger)] bg-[var(--danger-muted)] px-4 py-3" role="alert">
          <p className="text-sm text-[var(--danger)]">{mutation.error.message}</p>
          <Button className="mt-3" variant="secondary" size="sm" onClick={onAnalyze}>
            Try again
          </Button>
        </div>
      ) : insights ? (
        <div className="mt-5 space-y-5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {mutation.data.cached && (
              <span className="rounded-full bg-[var(--bg-muted)] px-2.5 py-1 font-semibold text-[var(--text-secondary)]">Cached result</span>
            )}
            <span className="text-[var(--text-muted)]">Generated {formatGeneratedAt(mutation.data.generatedAt)}</span>
          </div>
          <div>
            <p className="text-sm font-semibold text-[var(--text-primary)]">Summary</p>
            <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">{insights.summary}</p>
          </div>
          <InsightList title="Observations" items={insights.observations} renderItem={(item) => (
            <>
              <div className="flex items-start justify-between gap-3">
                <p className="font-semibold text-[var(--text-primary)]">{item.title}</p>
                <ImportanceBadge importance={item.importance} />
              </div>
              <p className="mt-1 text-sm leading-5 text-[var(--text-secondary)]">{item.description}</p>
            </>
          )} emptyLabel="No notable observations were identified." />
          <InsightList title="Recommendations" items={insights.recommendations} renderItem={(item) => (
            <>
              <p className="font-semibold text-[var(--text-primary)]">{item.title}</p>
              <p className="mt-1 text-sm leading-5 text-[var(--text-secondary)]">{item.description}</p>
            </>
          )} emptyLabel="No recommendations are available yet." />
          <InsightList title="Data limitations" items={insights.limitations} renderItem={(item) => (
            <p className="text-sm leading-5 text-[var(--text-secondary)]">{item}</p>
          )} emptyLabel="No important data limitations were reported." />
        </div>
      ) : (
        <p className="mt-5 text-sm text-[var(--text-muted)]">Choose a period, then analyze this link&apos;s traffic with AI.</p>
      )}
    </Card>
  )
}

function InsightList({ title, items = [], renderItem, emptyLabel }) {
  return (
    <div>
      <p className="text-sm font-semibold text-[var(--text-primary)]">{title}</p>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--text-muted)]">{emptyLabel}</p>
      ) : (
        <ul className="mt-2 space-y-2.5">
          {items.map((item, index) => (
            <li key={`${item.title || item}-${index}`} className="rounded-md border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-2.5">
              {renderItem(item)}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function ImportanceBadge({ importance }) {
  const styles = {
    high: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
    medium: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
    low: 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
  }
  return (
    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${styles[importance] || styles.low}`}>
      {importance}
    </span>
  )
}

function formatGeneratedAt(value) {
  if (!value) return 'just now'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'just now' : date.toLocaleString()
}

function StatCard({ label, value }) {
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] p-4">
      <p className="text-xs font-medium text-[var(--text-muted)]">{label}</p>
      <p className="mt-1.5 text-2xl font-bold text-[var(--text-primary)]">{value ?? 0}</p>
    </div>
  )
}

function Breakdown({ title, items = [] }) {
  const total = items.reduce((sum, item) => sum + (item.count || 0), 0) || 1

  return (
    <Card className="p-5">
      <p className="text-sm font-semibold text-[var(--text-primary)]">{title}</p>
      {items.length === 0 ? (
        <p className="mt-3 text-sm text-[var(--text-muted)]">No data yet.</p>
      ) : (
        <ul className="mt-3 space-y-2.5">
          {items.slice(0, 5).map((item) => (
            <li key={item._id || item.label}>
              <div className="mb-1 flex items-center justify-between text-sm">
                <span className="font-medium text-[var(--text-primary)]">{item._id || 'Unknown'}</span>
                <span className="text-[var(--text-muted)]">{item.count}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-muted)]">
                <div
                  className="h-full rounded-full bg-[var(--accent)]"
                  style={{ width: `${(item.count / total) * 100}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function LoadingState() {
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Skeleton className="h-[72px] rounded-lg" />
        <Skeleton className="h-[72px] rounded-lg" />
        <Skeleton className="h-[72px] rounded-lg" />
        <Skeleton className="h-[72px] rounded-lg" />
      </div>
      <Skeleton className="h-[220px] rounded-lg" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-[160px] rounded-lg" />
        <Skeleton className="h-[160px] rounded-lg" />
        <Skeleton className="h-[160px] rounded-lg" />
        <Skeleton className="h-[160px] rounded-lg" />
      </div>
    </div>
  )
}

function ErrorState({ message }) {
  return (
    <p className="rounded-md border border-[var(--danger)] bg-[var(--danger-muted)] px-4 py-3 text-sm text-[var(--danger)]" role="alert">
      {message}
    </p>
  )
}

function formatTimelineLabel(value, interval) {
  if (!value) return ''
  if (interval === 'day') return String(value).slice(5)
  if (interval === 'week') return `W${String(value).slice(-2)}`
  return String(value)
}
