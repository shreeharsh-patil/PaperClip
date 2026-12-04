import '../utility-workbench.css';
import { useEffect, useId, useRef, useState } from 'react';
import { Archive, Download, FileArchive, Folder, Upload } from 'lucide-react';
import { archiveLimits, createZip, inspectZip } from './archive-core';
import type { ArchiveEntry, InspectedArchive } from './archive-core';
import './archive.css';

type Props = { toolId: string; files?: File[] };
const size = (bytes: number) => bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MiB` :
  bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} KiB` : `${bytes} B`;

function download(bytes: Uint8Array<ArrayBuffer>, name: string, mime = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const link = document.createElement('a');
  link.download = name;
  link.href = url;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export default function ArchiveTool({ toolId, files }: Props) {
  const create = toolId === 'zip-create';
  const extract = toolId === 'zip-extract';
  const id = useId();
  const sequence = useRef(0);
  const [selection, setSelection] = useState<readonly File[]>([]);
  const [opened, setOpened] = useState<InspectedArchive | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const useFiles = (selected: readonly File[]) => {
    sequence.current++;
    setSelection(selected);
    setOpened(null);
    setBusy(false);
    setError('');
    setNotice('');
  };
  useEffect(() => {
    if (files) useFiles(files);
  }, [files]);
  useEffect(() => () => { sequence.current++; }, []);

  async function run() {
    const serial = ++sequence.current;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      if (create) {
        const bytes = await createZip(selection);
        if (serial !== sequence.current) return;
        download(bytes, 'paperclip-files.zip', 'application/zip');
        setNotice(`ZIP created from ${selection.length} ${selection.length === 1 ? 'file' : 'files'}.`);
      } else {
        if (selection.length !== 1) throw new Error('Choose exactly one ZIP archive.');
        const file = selection[0]!;
        if (file.size > archiveLimits.inputBytes) throw new Error('ZIP archives must be 64 MiB or smaller.');
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (serial !== sequence.current) return;
        const archive = inspectZip(bytes);
        setOpened(archive);
        setNotice(`Read ${archive.entries.length} archive ${archive.entries.length === 1 ? 'entry' : 'entries'}.`);
      }
    } catch (reason) {
      if (serial === sequence.current) setError(reason instanceof Error ? reason.message : 'Could not read the archive.');
    } finally {
      if (serial === sequence.current) setBusy(false);
    }
  }

  async function extractEntry(entry: ArchiveEntry) {
    if (!opened) return;
    const serial = ++sequence.current;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const bytes = await opened.extract(entry);
      if (serial !== sequence.current) return;
      download(bytes, entry.path.split('/').at(-1)!);
      setNotice('File verified and downloaded.');
    } catch (reason) {
      if (serial === sequence.current) setError(reason instanceof Error ? reason.message : 'Could not safely extract this entry.');
    } finally {
      if (serial === sequence.current) setBusy(false);
    }
  }

  return (
    <section className="archive-tool utility-wb" aria-label={create ? 'Create ZIP archive' : extract ? 'Extract ZIP files' : 'Inspect ZIP archive'}>
      <div className="archive-input wb-panel">
        <div className="wb-heading"><strong>Archive input</strong><span className="wb-kicker">Local files</span></div>
        <label htmlFor={id}><Upload size={19} /> {create ? 'Choose files' : 'Choose a ZIP file'}</label>
        <input id={id} type="file" multiple={create} accept={create ? undefined : '.zip,application/zip'}
          onChange={event => useFiles(Array.from(event.currentTarget.files ?? []))} />
        <span>{selection.length === 0
          ? create ? 'Up to 250 files, 60 MiB total' : 'Up to 64 MiB'
          : create ? `${selection.length} selected · ${size(selection.reduce((sum, file) => sum + file.size, 0))}`
          : selection.length === 1 ? selection[0]?.name : `${selection.length} files selected · choose one ZIP`}
        </span>
      </div>
      <div className="wb-actions">
        <button className="button button-primary" type="button" disabled={busy || selection.length === 0} onClick={() => void run()}>
          {create ? <Archive size={16} /> : <FileArchive size={16} />}
          {busy ? 'Working…' : create ? 'Create ZIP' : extract ? 'Open ZIP' : 'Inspect ZIP'}
        </button>
      </div>
      <p className="archive-note">
        {create
          ? 'Files are packaged without compression. Names must be unique and safe.'
          : 'Supports standard UTF-8 or ASCII ZIPs with stored or deflated entries. Links, encryption, ZIP64 and unsafe paths are rejected.'}
        {' '}Files stay on this device.
      </p>
      {notice && <p className="archive-note" role="status">{notice}</p>}
      {error && <p className="archive-error wb-alert" role="alert">{error}</p>}
      {opened && (
        <section className="wb-panel" aria-label="Archive contents">
          <div className="wb-heading"><strong>Directory</strong><span className="wb-kicker">Archive entries</span></div>
          <p className="archive-note">
            {opened.entries.length} entries · {size(opened.expandedBytes)} total declared size.
            {' '}{extract ? 'Select a file to verify and download it. Files are never opened or previewed here.'
              : 'Metadata only. Open ZIP Extract to decompress and verify file contents.'}
          </p>
          {opened.entries.length ? (
            <div className="archive-table-wrap" tabIndex={0} aria-label="Scrollable ZIP entry list">
              <table>
                <thead><tr><th scope="col">Entry</th><th scope="col">Packed</th><th scope="col">Expanded</th>{extract && <th scope="col">Download</th>}</tr></thead>
                <tbody>{opened.entries.map(entry => (
                  <tr key={entry.path}>
                    <th scope="row">{entry.directory && <Folder size={14} aria-hidden="true" />}<bdi>{entry.path}</bdi></th>
                    <td>{entry.directory ? '—' : size(entry.compressedBytes)}</td>
                    <td>{entry.directory ? '—' : size(entry.expandedBytes)}</td>
                    {extract && <td>{!entry.directory && <button className="button" type="button" disabled={busy}
                      aria-label={`Download ${entry.path}`} onClick={() => void extractEntry(entry)}>
                      <Download size={15} aria-hidden="true" /> Download
                    </button>}</td>}
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <p className="archive-note">This archive is empty.</p>}
        </section>
      )}
    </section>
  );
}
