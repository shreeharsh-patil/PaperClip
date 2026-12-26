import { TextField, TextWorkspaceAction } from '../../components/text-workspace/TextField'
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Download, FileUp, ListTree, Table2, WrapText } from 'lucide-react';
import {
  csvTable, decodeText, detectDelimiter, formatJson, jsonTable, MAX_TEXT_LENGTH,
  parseCsv, parseJson, serializeCsv, tableToJson, selectRows,
} from './data-core';
import type { Delimiter, JsonValue, TableData } from './data-core';
import './data.css';

const EXAMPLES = {
  csv: 'Project,Owner,Status,Hours\r\n"Field notes, May",Rina,Done,12\r\nCatalogue,Matteo,In progress,8\r\nPrint index,Sam,Queued,3',
  json: '{\n  "edition": 4,\n  "published": true,\n  "articles": [\n    { "title": "Field notes", "pages": 12 },\n    { "title": "Catalogue", "pages": 8 }\n  ]\n}',
};
const DELIMITER_NAMES = { ',': 'Comma', ';': 'Semicolon', '\t': 'Tab', '|': 'Pipe' } as const;
const PAGE_SIZE = 35;
type View = 'table' | 'tree' | 'formatted';
type Sort = { column: number; descending: boolean } | null;
type Result<T> = { value?: T; error?: string };
type Parsed = { csv?: string[][]; json?: JsonValue; delimiter?: Delimiter };
type Props = { toolId: string; files?: File[] };

const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'Could not read this data.';
function attempt<T>(fn: () => T): Result<T> {
  try { return { value: fn() }; } catch (error) { return { error: errorMessage(error) }; }
}

function TreeNode({ node, depth = 0, label }: { node: JsonValue; depth?: number; label?: string }) {
  const branch = node.kind === 'array' || node.kind === 'object';
  const key = label === undefined ? null : <span className="data-tree-key">{label === '' ? '""' : label}: </span>;
  if (!branch) {
    const value = formatJson(node, 0);
    return <div className="data-tree-leaf">{key}<span className={`data-tree-${node.kind}`}>{value.length > 500 ? value.slice(0, 496) + '…' : value}</span></div>;
  }
  const count = node.kind === 'object' ? node.entries.length : node.items.length;
  return <details open={depth === 0 ? true : undefined}>
    <summary>{key}<span className="data-subtle">{node.kind === 'object' ? `{ ${count} keys }` : `[ ${count} items ]`}</span></summary>
    <LazyChildren node={node} depth={depth} />
  </details>;
}

function LazyChildren({ node, depth }: { node: Extract<JsonValue, { kind: 'array' | 'object' }>; depth: number }) {
  // Keep the render budget bounded even for wide or deeply nested inputs.
  const ref = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(depth === 0);
  useEffect(() => {
    const details = ref.current?.parentElement as HTMLDetailsElement | undefined;
    if (!details) return;
    const onToggle = () => setExpanded(details.open);
    details.addEventListener('toggle', onToggle);
    return () => details.removeEventListener('toggle', onToggle);
  }, []);
  const entries = node.kind === 'object' ? node.entries : node.items.slice(0, 80).map((v, i): [string, JsonValue] => [String(i), v]);
  const count = node.kind === 'object' ? node.entries.length : node.items.length;
  return <div ref={ref} className="data-tree-children">
    {expanded && <>
      {entries.slice(0, 80).map(([label, child], i) => <TreeNode key={i} label={label} node={child} depth={depth + 1} />)}
      {count > 80 && <p className="data-subtle">First 80 of {count.toLocaleString()} entries. Export includes all entries.</p>}
    </>}
  </div>;
}

function DataTable({
  table, rows, sort, changeSort, page, changePage,
}: { table: TableData; rows: string[][]; sort: Sort; changeSort: (i: number) => void; page: number; changePage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const from = current * PAGE_SIZE;
  if (!table.columns.length) return <div className="empty-state">There are no columns to display.</div>;
  return <>
    <div className="data-table-frame" tabIndex={0} aria-label="Scrollable data preview">
      <table className="data-table">
        <thead><tr>
          {table.columns.map((column, i) =>
            <th key={i} scope="col" aria-sort={sort?.column === i ? sort.descending ? 'descending' : 'ascending' : undefined}>
              <button type="button" onClick={() => changeSort(i)} title={column}>
                <span>{column || '(empty key)'}</span>
                <span className="data-subtle" aria-hidden="true">{sort?.column === i ? sort.descending ? '↓' : '↑' : '↕'}</span>
              </button>
            </th>)}
        </tr></thead>
        <tbody>{rows.slice(from, from + PAGE_SIZE).map((row, index) =>
          <tr key={from + index}>{table.columns.map((_column, i) => <td key={i} title={row[i]?.slice(0, 500)}>{row[i] === undefined ? <span className="data-subtle" title="Missing value">—</span> : row[i].length > 500 ? row[i].slice(0, 496) + '…' : row[i]}</td>)}</tr>)}</tbody>
      </table>
    </div>
    {!rows.length && <p className="data-muted">No rows match the current filter.</p>}
    <div className="data-pagination">
      <span aria-live="polite">{rows.length ? `${from + 1}–${Math.min(from + PAGE_SIZE, rows.length)} of ${rows.length.toLocaleString()} rows` : '0 rows'}</span>
      <div className="button-row"><button className="button" type="button" disabled={current <= 0} onClick={() => changePage(current - 1)}>Previous</button>
        <button className="button" type="button" disabled={current + 1 >= pages} onClick={() => changePage(current + 1)}>Next</button></div>
    </div>
  </>;
}

export default function DataTool({ toolId, files }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const kind = toolId.toLowerCase().includes('json') ? 'json' : 'csv';
  const [source, setSource] = useState('');
  const [name, setName] = useState('');
  const [notice, setNotice] = useState('');
  const [reading, setReading] = useState(false);
  const [fileError, setFileError] = useState('');
  const [delimiterMode, setDelimiterMode] = useState<Delimiter | 'auto'>('auto');
  const [header, setHeader] = useState(true);
  const [protect, setProtect] = useState(true);
  const [view, setView] = useState<View>(kind === 'csv' ? 'table' : 'tree');
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState<Sort>(null);
  const [page, setPage] = useState(0);
  const [indent, setIndent] = useState(2);
  const preview = useDeferredValue(source);

  function clearView() { setFilter(''); setSort(null); setPage(0); }
  function replaceSource(text: string, filename = '') {
    generation.current += 1;
    setReading(false);
    if (text.length > MAX_TEXT_LENGTH) {
      setFileError('This text exceeds the 2 MiB input limit.');
      return;
    }
    setSource(text);
    setName(filename);
    setFileError('');
    setNotice('');
    clearView();
  }

  async function openFile(file: File, total = 1) {
    const epoch = ++generation.current;
    setReading(true);
    setFileError('');
    setNotice('');
    try {
      if (file.size > MAX_TEXT_LENGTH) throw new Error('This file is larger than the 2 MiB limit.');
      const text = decodeText(await file.arrayBuffer());
      if (epoch !== generation.current) return;
      setSource(text);
      setName(file.name);
      setNotice(total > 1 ? `Opened ${file.name}. This studio works on one file at a time.` : '');
      clearView();
    } catch (error) {
      if (epoch === generation.current) setFileError(errorMessage(error));
    } finally {
      if (epoch === generation.current) setReading(false);
    }
  }

  const incomingFile = files?.[0];
  useEffect(() => {
    replaceSource('');
    setView(kind === 'csv' ? 'table' : 'tree');
    if (incomingFile) void openFile(incomingFile, files?.length);
    return () => { generation.current += 1; };
    // A new tool or a new incoming file supersedes any in-flight local read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, incomingFile]);

  const parsed = useMemo<Result<Parsed>>(() => {
    if (kind === 'json') {
      if (!preview.trim()) return {};
      return attempt(() => ({ json: parseJson(preview) }));
    }
    if (!preview.length) return {};
    return attempt(() => {
      const delimiter = delimiterMode === 'auto' ? detectDelimiter(preview) : delimiterMode;
      return { csv: parseCsv(preview, delimiter), delimiter };
    });
  }, [kind, preview, delimiterMode]);
  const rowsResult = useMemo<Result<TableData>>(() => {
    const payload = parsed.value;
    if (payload?.csv) return { value: csvTable(payload.csv, header) };
    if (payload?.json) {
      const root = payload.json;
      return attempt(() => jsonTable(root));
    }
    return {};
  }, [parsed.value, header]);
  const table = rowsResult.value;
  const rows = useMemo(() => table ? selectRows(table.rows, filter, sort) : [], [table, filter, sort]);
  const textResult = useMemo<Result<string>>(() => {
    const payload = parsed.value;
    if (view !== 'formatted' || !payload) return {};
    return attempt(() => {
      const node = payload.json ?? (table ? tableToJson({ columns: table.columns, rows }) : undefined);
      return node ? formatJson(node, indent) : '';
    });
  }, [view, parsed.value, table, rows, indent]);

  function download(useJson: boolean) {
    try {
      let contents: string;
      const extension = useJson ? 'json' : parsed.value?.delimiter === '\t' ? 'tsv' : 'csv';
      if (useJson) {
        const node = parsed.value?.json ?? (table ? tableToJson({ columns: table.columns, rows }) : undefined);
        if (!node) return;
        contents = formatJson(node, indent);
      } else {
        if (!table?.columns.length) return;
        const headings = kind === 'json' ? table.columns : header ? parsed.value?.csv?.[0] : undefined;
        const output = headings ? [headings, ...rows] : rows;
        contents = serializeCsv(output, parsed.value?.delimiter, protect);
      }
      const basename = name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}._-]/gu, '_').slice(0, 96) || 'paperclip-data';
      const mime = useJson ? 'application/json' : extension === 'tsv' ? 'text/tab-separated-values' : 'text/csv';
      const url = URL.createObjectURL(new Blob([contents], { type: `${mime};charset=utf-8` }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${basename}.${extension}`;
      document.body.appendChild(anchor);
      try { anchor.click(); } finally { anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1_000); }
      setNotice(`Saved ${anchor.download}.`);
    } catch (error) {
      setNotice(errorMessage(error));
    }
  }

  const tabChoices: [View, string, typeof Table2][] = kind === 'json'
    ? [['tree', 'Tree', ListTree], ['table', 'Table', Table2], ['formatted', 'JSON', WrapText]]
    : [['table', 'Table', Table2], ['formatted', 'JSON', WrapText]];
  const waiting = reading || source !== preview;
  const valid = Boolean(parsed.value && !waiting);
  const columnWidthMismatch = kind === 'csv' && table?.rows.some(row => row.length !== table.columns.length);

  return <div className="data-tool">
    <section className="tool-panel data-source" aria-label="Data input">
      <div className="data-bar">
        <label className="data-label" htmlFor={`${id}-source`}>{kind.toUpperCase()} source</label>
        <div className="button-row">
          <input ref={input} type="file" accept={kind === 'csv' ? '.csv,.tsv,.txt' : '.json,.txt,application/json'} hidden
            onChange={event => { const file = event.currentTarget.files?.[0]; if (file) void openFile(file); event.currentTarget.value = ''; }} />
          <button className="button" type="button" onClick={() => input.current?.click()}><FileUp aria-hidden /> Open file</button>
          <button className="button button-ghost" type="button" onClick={() => replaceSource(EXAMPLES[kind])}>Load example</button>
          <button className="button button-ghost" type="button" disabled={!source && !reading} onClick={() => replaceSource('')}>Clear</button>
        </div>
      </div>
      <TextField workspaceName={kind.toUpperCase() + " source"} format={kind === 'json' ? 'json' : 'text'} id={`${id}-source`} className="data-editor" aria-describedby={`${id}-source-help`} spellCheck={false} autoCapitalize="off" autoCorrect="off"
        placeholder={`Paste ${kind.toUpperCase()} here…`} value={source}
        onValueChange={replaceSource} />
      <p className="data-muted" id={`${id}-source-help`}>{name ? `${name} · ` : ''}UTF-8 · Up to 2 MiB · Processed in this browser</p>
      {kind === 'csv' && <div className="data-options">
        <label className="data-label">Delimiter <select value={delimiterMode} onChange={e => { setDelimiterMode(e.currentTarget.value as Delimiter | 'auto'); clearView(); }}>
          <option value="auto">Auto-detect</option>
          {Object.entries(DELIMITER_NAMES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label className="data-check"><input type="checkbox" checked={header} onChange={e => { setHeader(e.currentTarget.checked); clearView(); }} /> First row contains headings</label>
      </div>}
      {fileError && <p className="data-error" role="alert">{fileError}</p>}
      {parsed.error && !waiting && <p className="data-error" role="alert">{parsed.error}</p>}
    </section>

    <section className="tool-panel data-results" aria-label="Data preview">
      <div className="data-bar">
        <span className="data-label">Preview</span>
        <div className="data-view" role="group" aria-label="Preview format">
          {tabChoices.map(([value, label, Icon]) => <button type="button" key={value} aria-pressed={view === value} className="button"
            onClick={() => setView(value)}><Icon aria-hidden /> {label}</button>)}
        </div>
      </div>
      {!valid ? <div className="empty-state">{waiting ? 'Reading data…' : parsed.error ? 'Fix the source to see a preview.' : 'Open a file or paste data to begin.'}</div> :
        view === 'tree' && parsed.value?.json ? <div className="data-tree"><TreeNode node={parsed.value.json} /></div> :
          view === 'formatted' ? <>
            <label className="data-label data-indent">Indentation <select value={indent} onChange={e => setIndent(Number(e.currentTarget.value))}>
              <option value="2">2 spaces</option><option value="4">4 spaces</option><option value="0">Minified</option>
            </select></label>
            {textResult.error ? <p className="data-error" role="alert">{textResult.error}</p> :
              <div>
                <pre className="data-formatted" tabIndex={0} aria-label="Formatted JSON">{textResult.value?.slice(0, 60_000)}</pre>
                <div className="pc-text-field-action"><TextWorkspaceAction name="Formatted JSON" value={textResult.value ?? ''} format="json" /></div>
              </div>}
            {(textResult.value?.length ?? 0) > 60_000 && <p className="data-muted">Preview limited to 60,000 characters. The file export contains all data.</p>}
          </> :
            rowsResult.error ? <p className="data-error" role="alert">{rowsResult.error}</p> :
              table ? <>
                <div className="data-bar">
                  <label className="data-search">Filter rows <input type="search" placeholder="Find a value" value={filter} onChange={e => { setFilter(e.currentTarget.value); setPage(0); }} /></label>
                  <span className="data-muted">{table.rows.length.toLocaleString()} rows · {table.columns.length.toLocaleString()} columns{parsed.value?.delimiter ? ` · ${DELIMITER_NAMES[parsed.value.delimiter]}` : ''}</span>
                </div>
                <DataTable table={table} rows={rows} sort={sort} changeSort={column => { setSort(s => ({ column, descending: s?.column === column ? !s.descending : false })); setPage(0); }} page={page} changePage={setPage} />
                {columnWidthMismatch && <p className="data-muted">Some rows have missing cells. In converted JSON these cells become null.</p>}
              </> : null}
      <div className="data-export">
        <div className="button-row">
          <button type="button" className="button button-primary" disabled={!valid || (kind === 'csv' && !table?.columns.length)}
            onClick={() => download(kind === 'json')}><Download aria-hidden /> Download {kind === 'json' ? 'JSON' : parsed.value?.delimiter === '\t' ? 'TSV' : 'CSV'}</button>
          <button type="button" className="button" disabled={!valid || !table?.columns.length}
            onClick={() => download(kind === 'csv')}>Convert to {kind === 'csv' ? 'JSON' : 'CSV'}</button>
        </div>
        <label className="data-check"><input type="checkbox" checked={protect} onChange={e => setProtect(e.currentTarget.checked)} /> Escape formula-like cells in spreadsheet exports</label>
        {valid && <p className="data-muted">{kind === 'csv' ? 'Exports include sorted and filtered rows. JSON conversions keep cell values as text.' : 'JSON download keeps the entire document. CSV export uses sorted and filtered table rows; nested values become JSON text.'}</p>}
        <p className="data-message" role="status">{notice}</p>
      </div>
    </section>
  </div>;
}
