import { useMemo } from 'react'
import { explainCron, nextCronRuns } from './cron'
import { attempt, ErrorNote, Stats } from '../dev-suite/ui'

export function CronResult({ expression, fields = false }: { expression: string; fields?: boolean }) {
  const { value, error } = useMemo(() => attempt(() => ({ ...explainCron(expression), runs: nextCronRuns(expression, new Date()) })), [expression])
  if (!value) return <ErrorNote>{error}</ErrorNote>
  return <>
    <p role="status"><strong>{value.summary}</strong></p>
    {fields && <Stats small rows={value.fields} />}
    {value.runs.length ? <div className="field"><span>Next runs in your time zone</span>
      <ol>{value.runs.map(run => <li key={run.getTime()}>{run.toLocaleString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</li>)}</ol></div>
      : <p role="alert">This date never occurs, so the job would never run.</p>}
  </>
}
