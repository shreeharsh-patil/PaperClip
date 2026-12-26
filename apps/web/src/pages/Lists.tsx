import { Link } from 'react-router-dom'
import { FileText } from 'lucide-react'
import { byIds } from '../catalog'
import { Button } from '../components/button'
import { type IntakeFile } from '../intake'
import { usePrefs } from '../preferences'
import { Rows } from '../shell/Tile'
import { PageHead, usePageTitle } from '../shell/page'
import { displaySize, formatLabel } from '../shell/file-label'

export function RecentFiles({ files, reopen }: { files: IntakeFile[]; reopen: (file: IntakeFile) => void }) {
  return (
    <ul className="intake-files recent-file-list">
      {files.map(file => (
        <li key={file.id}>
          <FileText size={18} aria-hidden="true" />
          <div className="intake-file-name">
            <strong>{file.file.name}</strong>
            <small>{formatLabel(file)}, {displaySize(file.file.size)}</small>
          </div>
          <Button variant="secondary" aria-label={`Reopen ${file.file.name}`} onClick={() => reopen(file)}>Reopen</Button>
        </li>
      ))}
    </ul>
  )
}

export function RecentPage({ files, reopen, clearFiles }: { files: IntakeFile[]; reopen: (file: IntakeFile) => void; clearFiles: () => void }) {
  const recent = usePrefs(s => s.recent)
  const remember = usePrefs(s => s.remember)
  const clear = usePrefs(s => s.clear)
  usePageTitle('Recent', 'Tools and files you opened recently.')
  return (
    <>
      <PageHead title="Recent">Your tool history is saved in this browser. Files are forgotten when you close or reload the tab.</PageHead>
      <section className="block">
        <header><h2>Files in this tab</h2>{files.length > 0 && <Button variant="secondary" onClick={clearFiles}>Clear files</Button>}</header>
        {files.length ? <RecentFiles files={files} reopen={reopen} /> : <p className="empty-state">No files opened yet. Drop one anywhere on the page to start.</p>}
      </section>
      <section className="block">
        <header><h2>Tools</h2>{recent.length > 0 && <Button variant="secondary" onClick={clear}>Clear tools</Button>}</header>
        {remember
          ? <Rows items={byIds(recent)} empty="Tools you open will show up here." />
          : <p className="empty-state">Tool history is off. You can turn it on in <Link to="/settings">Settings</Link>.</p>}
      </section>
    </>
  )
}

const STARTERS = ['compress-image', 'merge-pdf', 'json-formatter', 'password-generator', 'csv-studio', 'word-counter']

export function PinnedPage() {
  const pinned = byIds(usePrefs(s => s.favorites))
  usePageTitle('Pinned', 'Tools you pinned to reach them quickly.')
  return (
    <>
      <PageHead title="Pinned">Use the star on any tool to keep it here.</PageHead>
      {pinned.length ? <Rows items={pinned} /> : (
        <section className="block"><header><h2>Some to start with</h2></header><Rows items={byIds(STARTERS)} /></section>
      )}
    </>
  )
}
