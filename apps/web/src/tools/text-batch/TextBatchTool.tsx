import { TextField, TextWorkspaceAction } from '../../components/text-workspace/TextField'
import '../utility-workbench.css';
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Copy, Download, FileUp } from 'lucide-react';
import { MAX_SOURCE, runTextTool, textToolIds } from './text-core';
import type { TextOptions, TextToolId } from './text-core';
import './text-batch.css';

type Props = { toolId: string; files?: File[] };
const MAX_PREVIEW = 48_000;
const ACCEPT = '.txt,.md,.csv,.tsv,.log,text/plain,text/markdown,text/csv';
const examples: Record<TextToolId, string> = {
  'reverse-lines': 'First page\nSecond page\nLast page',
  'find-replace': 'Find a word. A word can appear twice.',
  'text-diff': 'Cover page\nDraft notes\nFinal page',
  'line-numbers': 'Cover page\n\nIndex\nChapter one',
  'reading-time': 'A small library needs careful planning. Keep the shelves accessible, label unfamiliar sections, and leave room for the next collection.',
  'slug-generator': 'Crème brûlée: the cook’s notes',
  'extract-urls': 'Read (https://example.com/notes?q=paper) and www.example.org/index.',
  'extract-emails': 'Contact notes+review@example.com or editor@example.org.',
  'extract-hashtags': 'Inside the library: #Paperclip #SãoPaulo #मराठी #Paperclip',
  'extract-mentions': 'Thanks to @editor and @संपादक. Email notes@example.com.',
  'whitespace-visualizer': 'A line with a tab\tand a non-breaking\u00a0space.\r\nHere is a zero-width\u200bspace.',
  'unicode-inspector': 'é, e\u0301, 🐈‍⬛, नमस्ते',
};
const extract = (id: string) => id.startsWith('extract-');

function filename(name: string, tool: string) {
  const stem = name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}._-]/gu, '_').slice(0, 72);
  return `${stem || 'paperclip'}-${tool}.txt`;
}

export default function TextBatchTool({ toolId, files }: Props) {
  const uid = useId();
  const [source, setSource] = useState('');
  const [alternate, setAlternate] = useState('');
  const [fileName, setFileName] = useState('');
  const [otherFile, setOtherFile] = useState('');
  const [inputError, setInputError] = useState('');
  const [notice, setNotice] = useState('');
  const [options, setOptions] = useState<TextOptions>({});
  const [reading, setReading] = useState(0);
  const input1 = useRef<HTMLInputElement>(null);
  const input2 = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const id = textToolIds.find(candidate => candidate === toolId);
  const dSource = useDeferredValue(source);
  const dAlternate = useDeferredValue(alternate);
  const dOptions = useDeferredValue(options);

  function setOption<K extends keyof TextOptions>(key: K, value: TextOptions[K]) {
    setOptions(prev => ({ ...prev, [key]: value }));
    setNotice('');
  }
  function edit(text: string, second = false) {
    generation.current += 1;
    setReading(0);
    setNotice('');
    if (text.length > MAX_SOURCE) {
      setInputError('Text exceeds the 512 KiB limit.');
      return;
    }
    setInputError('');
    if (second) setAlternate(text); else setSource(text);
  }

  async function loadFiles(first?: File, second?: File) {
    const token = ++generation.current;
    setInputError('');
    setNotice('');
    setReading(Number(Boolean(first)) + Number(Boolean(second)));
    const read = async (file?: File) => {
      if (!file) return undefined;
      if (file.size > MAX_SOURCE) throw new Error(`${file.name} exceeds the 512 KiB limit.`);
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      } catch {
        throw new Error(`${file.name} could not be read as UTF-8 text.`);
      }
    };
    try {
      const [left, right] = await Promise.all([read(first), read(second)]);
      if (generation.current !== token) return;
      if (left !== undefined) { setSource(left); setFileName(first!.name); }
      if (right !== undefined) { setAlternate(right); setOtherFile(second!.name); }
    } catch (e) {
      if (generation.current === token) setInputError(e instanceof Error ? e.message : 'Unable to read this file.');
    } finally {
      if (generation.current === token) setReading(0);
    }
  }

  const incoming = files?.[0];
  const incomingOther = id === 'text-diff' ? files?.[1] : undefined;
  useEffect(() => {
    setSource(''); setAlternate(''); setFileName(''); setOtherFile(''); setOptions({}); setInputError(''); setNotice('');
    if (incoming || incomingOther) void loadFiles(incoming, incomingOther);
    else setReading(0);
    return () => { generation.current += 1; };
    // Only new staged files or a changed tool should reset the studio.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, incoming, incomingOther]);

  const computation = useMemo(() => {
    if (!id || (!dSource && !(id === 'text-diff' && dAlternate))) return {};
    if (id === 'find-replace' && !dOptions.find) return {};
    try {
      return { result: runTextTool(id, dSource, { ...dOptions, other: dAlternate }) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Unable to process the text.' };
    }
  }, [id, dSource, dAlternate, dOptions]);

  if (!id) return <p className="empty-state">This text tool could not be found.</p>;

  function sample() {
    edit(examples[id!]);
    setFileName('');
    setOtherFile('');
    if (id === 'text-diff') setAlternate('Cover page\nNew introduction\nFinal page');
    if (id === 'find-replace') setOptions({ find: 'word', replace: 'phrase' });
  }
  async function copy(output: string) {
    try { await navigator.clipboard.writeText(output); setNotice('Copied to clipboard.'); }
    catch { setNotice('Clipboard access is unavailable. Select the output or download it instead.'); }
  }
  function download(output: string) {
    const url = URL.createObjectURL(new Blob([output], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename(fileName, id!);
    document.body.append(link);
    try { link.click(); setNotice('Download started.'); }
    catch { setNotice('Could not start the download.'); }
    finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }

  const updating = reading > 0 || source !== dSource || alternate !== dAlternate || options !== dOptions;
  const result = updating ? undefined : computation.result;
  const showDiff = Boolean(result?.rows?.length) && (result?.output.length ?? 0) < MAX_PREVIEW;
  const renderSource = (second = false) => {
    const suffix = second ? 'updated' : 'source';
    const text = second ? alternate : source;
    const currentName = second ? otherFile : fileName;
    const input = second ? input2 : input1;
    return <div className="field text-batch-input">
      <div className="text-batch-bar wb-heading">
        <label htmlFor={`${uid}-${suffix}`}>{id === 'text-diff' ? (second ? 'Updated text' : 'Original text') : 'Source text'}</label>
        <input type="file" accept={ACCEPT} ref={input} hidden
          onChange={e => { const file = e.currentTarget.files?.[0]; if (file) void (second ? loadFiles(undefined, file) : loadFiles(file)); e.currentTarget.value = ''; }} />
        <button className="button" type="button" onClick={() => input.current?.click()}><FileUp aria-hidden /> {second ? 'Open updated file' : 'Open text file'}</button>
      </div>
      <TextField workspaceName={id === 'text-diff' ? (second ? 'Updated text' : 'Original text') : 'Source text'} maxLength={MAX_SOURCE} format="prose" id={`${uid}-${suffix}`} className="text-batch-editor" value={text} spellCheck={false}
        autoCapitalize="off" autoCorrect="off" placeholder="Paste or type text here…" onValueChange={value => edit(value, second)} />
      {currentName && <span className="text-batch-meta">{currentName}</span>}
    </div>;
  };

  return <div className="text-batch utility-wb">
    <div className="text-batch-actions">
      <p className="text-batch-meta">UTF-8 · 512 KiB per input · Never uploaded</p>
      <div className="wb-actions">
        <button type="button" className="button button-ghost" onClick={sample}>Load example</button>
        <button type="button" className="button button-ghost" disabled={!source && !alternate && !reading} onClick={() => {
          edit(''); setAlternate(''); setFileName(''); setOtherFile(''); setInputError('');
        }}>Clear</button>
      </div>
    </div>
    <div className={id === 'text-diff' ? 'text-batch-compare' : undefined}>
      {renderSource()}
      {id === 'text-diff' && renderSource(true)}
    </div>
    {id === 'find-replace' && <div className="text-batch-options">
      <label className="field">Find literally<input value={options.find ?? ''} maxLength={2048} onChange={e => setOption('find', e.currentTarget.value)} placeholder="Text to find" /></label>
      <label className="field">Replace with<input value={options.replace ?? ''} maxLength={MAX_SOURCE} onChange={e => setOption('replace', e.currentTarget.value)} placeholder="Leave blank to remove" /></label>
      <label className="text-batch-check"><input type="checkbox" checked={options.caseSensitive ?? true} onChange={e => setOption('caseSensitive', e.currentTarget.checked)} /> Match case</label>
      <label className="text-batch-check"><input type="checkbox" checked={options.firstOnly ?? false} onChange={e => setOption('firstOnly', e.currentTarget.checked)} /> First occurrence only</label>
    </div>}
    {id === 'line-numbers' && <div className="text-batch-options">
      <label className="field">Start at<input type="number" min="0" max="1000000" disabled={options.removeNumbers} value={Number.isNaN(options.start) ? '' : (options.start ?? 1)} onChange={e => setOption('start', e.currentTarget.valueAsNumber)} /></label>
      <label className="text-batch-check"><input type="checkbox" checked={options.removeNumbers ?? false} onChange={e => setOption('removeNumbers', e.currentTarget.checked)} /> Remove number prefixes instead</label>
    </div>}
    {id === 'reading-time' && <div className="text-batch-options">
      <label className="field">Reading speed (words/min)<input type="number" min="30" max="1200" value={Number.isNaN(options.readingSpeed) ? '' : (options.readingSpeed ?? 238)} onChange={e => setOption('readingSpeed', e.currentTarget.valueAsNumber)} /></label>
      <label className="field">Speaking speed (words/min)<input type="number" min="30" max="1200" value={Number.isNaN(options.speakingSpeed) ? '' : (options.speakingSpeed ?? 130)} onChange={e => setOption('speakingSpeed', e.currentTarget.valueAsNumber)} /></label>
    </div>}
    {id === 'slug-generator' && <label className="text-batch-check"><input type="checkbox" checked={options.ascii ?? false} onChange={e => setOption('ascii', e.currentTarget.checked)} /> ASCII only (fold accents; omit characters without a simple ASCII form)</label>}
    {extract(id) && <label className="text-batch-check"><input type="checkbox" checked={options.unique ?? true} onChange={e => setOption('unique', e.currentTarget.checked)} /> Show each exact match only once</label>}
    {id === 'whitespace-visualizer' && <p className="text-batch-meta">· space · ⇥ tab · ↵ LF · ␍ CR · ⍽ non-breaking space · [ZWSP] zero-width space</p>}
    {inputError && <p className="text-batch-error wb-alert" role="alert">{inputError}</p>}
    {computation.error && !updating && <p className="text-batch-error wb-alert" role="alert">{computation.error}</p>}
    <section className="text-batch-result wb-panel" aria-label="Text result">
      <div className="text-batch-bar wb-heading">
        <strong>{result?.summary ?? 'Result'}</strong>
        <div className="wb-actions">
          {result?.output && <TextWorkspaceAction name={showDiff ? 'Line-by-line diff' : 'Output text'} value={result.output}
            format={showDiff || id === 'whitespace-visualizer' ? 'text' : 'prose'} />}
          <button type="button" className="button" disabled={!result?.output} onClick={() => void copy(result!.output)}><Copy aria-hidden /> Copy</button>
          <button type="button" className="button button-primary" disabled={!result?.output} onClick={() => download(result!.output)}><Download aria-hidden /> Download</button>
        </div>
      </div>
      {result?.measures && <dl className="text-batch-measures">{result.measures.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>}
      {result?.output ? showDiff
        ? <pre className="text-batch-output text-batch-diff" aria-label="Line-by-line diff" tabIndex={0}>
          {result.rows!.map((row, i) => <span key={i} data-line={row.type}>{row.type === 'added' ? '+ ' : row.type === 'removed' ? '- ' : '  '}{row.value}</span>)}
        </pre>
        : <pre className="text-batch-output" aria-label="Output text" tabIndex={0}>{result.output.slice(0, MAX_PREVIEW)}</pre>
        : <div className="empty-state">{updating ? 'Processing locally…' : computation.error ? 'Fix the input to continue.' : result ? 'This operation produced no text.' : id === 'find-replace' && source ? 'Enter text to find.' : 'Add or load source text to begin.'}</div>}
      {result && result.output.length > MAX_PREVIEW && <p className="text-batch-meta">Preview shortened. Downloads and clipboard use the complete result.</p>}
      <p className="text-batch-meta text-batch-notice" role="status">{notice}</p>
    </section>
  </div>;
}
