import { TextField, TextWorkspaceAction } from '../../components/text-workspace/TextField'
import '../utility-workbench.css';
import { useEffect, useId, useRef, useState } from 'react';
import { Check, Copy, Download, FileUp, LockKeyhole, UnlockKeyhole } from 'lucide-react';
import {
  checksumAlgorithms, cleanUrl, decryptText, encryptText, inspectJwt, MAX_ENVELOPE_CHARACTERS,
  MAX_FILE_BYTES, MAX_PASSPHRASE_CHARACTERS, MAX_PLAINTEXT_BYTES, MAX_TOKEN_CHARACTERS,
  MAX_URL_CHARACTERS, verifyFileChecksum,
} from './security-core';
import type { ChecksumAlgorithm } from './security-core';
import './security-batch.css';

type Props = { toolId: string; files?: File[] };
const toError = (e: unknown) => e instanceof Error ? e.message : 'Unable to complete the local operation.';
const detail = (value: boolean, text: string) => value ? text : '';
const ABC_SHA256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

async function copy(text: string) {
  await navigator.clipboard.writeText(text);
}
function save(name: string, text: string) {
  const uri = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = uri;
  link.download = name;
  document.body.append(link);
  try { link.click(); }
  finally { link.remove(); setTimeout(() => URL.revokeObjectURL(uri), 1000); }
}

function Clipboard({ value, label, onNotice }: { value: string; label: string; onNotice: (text: string) => void }) {
  return <button type="button" className="button" onClick={() =>
    void copy(value).then(() => onNotice('Copied to clipboard.'), () => onNotice('Clipboard unavailable. Select the result to copy it manually.'))}>
    <Copy aria-hidden /> {label}
  </button>;
}

function Checksum({ incoming }: { incoming?: File }) {
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const [file, setFile] = useState<File>();
  const [algorithm, setAlgorithm] = useState<ChecksumAlgorithm>('SHA-256');
  const [expected, setExpected] = useState('');
  const [result, setResult] = useState<Awaited<ReturnType<typeof verifyFileChecksum>>>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [working, setWorking] = useState(false);
  function invalidate() {
    generation.current += 1;
    setResult(undefined); setError(''); setNotice(''); setWorking(false);
  }
  useEffect(() => {
    invalidate(); setFile(incoming);
    return () => { generation.current += 1; };
    // Only a newly staged file should reset the selected file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming]);

  async function verify() {
    if (!file || working) return;
    const token = ++generation.current;
    setWorking(true); setError(''); setResult(undefined); setNotice('');
    try {
      const value = await verifyFileChecksum(file, algorithm, expected);
      if (generation.current === token) setResult(value);
    } catch (e) {
      if (generation.current === token) setError(toError(e));
    } finally {
      if (generation.current === token) setWorking(false);
    }
  }

  return <div className="security-batch utility-wb">
    <p className="security-note wb-note">Use an expected checksum from a publisher you trust. A match confirms file integrity against that checksum, not the publisher’s identity.</p>
    <div className="security-row">
      <input ref={picker} hidden type="file" aria-label="File to check" onChange={event => {
        const selected = event.currentTarget.files?.[0];
        if (selected) { invalidate(); setFile(selected); }
        event.currentTarget.value = '';
      }} />
      <button type="button" className="button" onClick={() => picker.current?.click()}><FileUp aria-hidden /> Open local file</button>
      <span className="security-note wb-note" aria-live="polite">{file ? `${file.name} · ${file.size.toLocaleString()} bytes` : 'No file selected'}</span>
      <button type="button" className="button button-ghost" onClick={() => {
        invalidate(); setFile(new File(['abc'], 'checksum-example.txt', { type: 'text/plain' })); setAlgorithm('SHA-256'); setExpected(ABC_SHA256);
      }}>Load example</button>
    </div>
    <div className="security-check-inputs">
      <label className="field" htmlFor={`${id}-algorithm`}>Algorithm
        <select id={`${id}-algorithm`} value={algorithm} onChange={event => { invalidate(); setAlgorithm(event.currentTarget.value as ChecksumAlgorithm); }}>
          {checksumAlgorithms.map(item => <option key={item} value={item}>{item}</option>)}
        </select>
      </label>
      <label className="field" htmlFor={`${id}-expected`}>Expected checksum (hex, optional)
        <input id={`${id}-expected`} type="text" value={expected} maxLength={256} autoCapitalize="off" spellCheck={false}
          onChange={event => { invalidate(); setExpected(event.currentTarget.value); }} placeholder="Paste the checksum from a trusted source" />
      </label>
    </div>
    <div className="wb-actions">
      <button className="button button-primary" type="button" onClick={() => void verify()} disabled={!file || working}>
        <Check aria-hidden /> {working ? 'Calculating…' : expected.trim() ? 'Verify checksum' : 'Calculate checksum'}
      </button>
      <button className="button button-ghost" type="button" disabled={!file && !expected} onClick={() => { invalidate(); setFile(undefined); setExpected(''); }}>Clear</button>
    </div>
    <p className="security-note wb-note">Up to 50 MiB. The browser buffers the file locally to compute its digest; it does not upload it.</p>
    {error && <p className="security-alert wb-alert" role="alert">{error}</p>}
    {result && <section className={`security-result ${detail(result.matches === true, 'security-success')}`} aria-label="Verification result" aria-live="polite">
      <strong>{result.matches === null ? 'Checksum calculated · not compared' : result.matches ? 'Checksum matches' : 'Checksum does not match'}</strong>
      <span className="security-note wb-note">Calculated {result.algorithm}</span>
      <pre className="security-output wb-readout" tabIndex={0}>{result.actual}</pre>
      <TextWorkspaceAction name="File checksum" value={result.actual} />
      <div className="wb-actions"><Clipboard value={result.actual} label="Copy calculated checksum" onNotice={setNotice} /></div>
    </section>}
    <span className="security-status" role="status">{notice}</span>
  </div>;
}

function CryptoText({ decrypt, incoming }: { decrypt: boolean; incoming?: File }) {
  const id = useId();
  const generation = useRef(0);
  const picker = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [result, setResult] = useState<string>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [working, setWorking] = useState(false);
  const cap = decrypt ? MAX_ENVELOPE_CHARACTERS + 16 : MAX_PLAINTEXT_BYTES;
  function invalidate() {
    generation.current += 1;
    setError(''); setNotice(''); setResult(undefined); setWorking(false);
  }
  async function read(file: File) {
    invalidate();
    const token = generation.current;
    setWorking(true);
    try {
      if (file.size > cap + 3) throw new Error(decrypt ? 'This encrypted message is too large.' : 'This file exceeds the 256 KiB text limit.');
      let text: string;
      try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer()); }
      catch { throw new Error('Choose a valid UTF-8 text file.'); }
      if (generation.current === token) setSource(text);
    } catch (e) {
      if (generation.current === token) setError(toError(e));
    } finally {
      if (generation.current === token) setWorking(false);
    }
  }
  useEffect(() => {
    invalidate(); setSource(''); setPassphrase('');
    if (incoming) void read(incoming);
    return () => { generation.current += 1; };
    // A new staged file replaces all contents, including the prior passphrase.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [decrypt, incoming]);

  async function run() {
    if (working || !source || !passphrase) return;
    const token = ++generation.current;
    setWorking(true); setError(''); setNotice(''); setResult(undefined);
    try {
      if (!decrypt && Array.from(passphrase).length < 12) throw new Error('Use at least 12 characters. A long, unique passphrase is stronger.');
      const operation = decrypt ? decryptText : encryptText;
      const output = await operation(source, passphrase);
      if (generation.current === token) {
        setPassphrase('');
        setResult(output);
      }
    } catch (e) {
      if (generation.current === token) setError(toError(e));
    } finally {
      if (generation.current === token) setWorking(false);
    }
  }

  return <div className="security-batch utility-wb">
    <p className="security-note wb-note">Paperclip v1 · AES-256-GCM · Everything stays in this tab. No password recovery.</p>
    <div className="field">
      <div className="security-bar">
        <label htmlFor={`${id}-text`}>{decrypt ? 'Paperclip encrypted message' : 'Plaintext'}</label>
        <input type="file" accept=".txt,.md,text/plain,text/markdown" ref={picker} hidden aria-label="Text file"
          onChange={event => { const item = event.currentTarget.files?.[0]; if (item) void read(item); event.currentTarget.value = ''; }} />
        <button type="button" onClick={() => picker.current?.click()} className="button"><FileUp aria-hidden /> Open text file</button>
      </div>
      <TextField workspaceName={decrypt ? "Encrypted message" : "Plaintext message"} className="security-editor" id={`${id}-text`} value={source} maxLength={cap} spellCheck={false} autoCapitalize="off" autoCorrect="off"
        autoComplete="off" placeholder={decrypt ? 'paperclip-v1.…' : 'Paste text to encrypt…'}
        onValueChange={value => { invalidate(); setSource(value); }} />
    </div>
    <label className="field" htmlFor={`${id}-key`}>Passphrase
      <input id={`${id}-key`} type="password" value={passphrase} autoComplete="off" spellCheck={false} maxLength={MAX_PASSPHRASE_CHARACTERS}
        onChange={event => { invalidate(); setPassphrase(event.currentTarget.value); }} aria-describedby={`${id}-hint`} />
    </label>
    <p className="security-note wb-note" id={`${id}-hint`}>{decrypt ? 'Enter the original passphrase exactly. It is cleared after a successful decryption.' : 'Use a long, unique passphrase. Keep it separate from the encrypted message.'}</p>
    <div className="wb-actions">
      <button className="button button-primary" type="button" onClick={() => void run()} disabled={working || !source || !passphrase}>
        {decrypt ? <UnlockKeyhole aria-hidden /> : <LockKeyhole aria-hidden />} {working ? 'Working locally…' : decrypt ? 'Decrypt' : 'Encrypt'}
      </button>
      <button className="button button-ghost" type="button" onClick={() => { invalidate(); setSource(''); setPassphrase(''); }}
        disabled={!source && !result && !passphrase && !working}>Clear all</button>
    </div>
    {error && <p className="security-alert wb-alert" role="alert">{error}</p>}
    {result !== undefined && <section className="security-result" aria-label={decrypt ? 'Decrypted result' : 'Encrypted result'}>
      <strong>{decrypt ? 'Decrypted plaintext' : 'Encrypted message'}</strong>
      <pre className="security-output wb-readout" tabIndex={0}>{result}</pre>
      <TextWorkspaceAction name={decrypt ? 'Decrypted plaintext' : 'Encrypted message'} value={result} />
      {decrypt
        ? <p className="security-note wb-note">Sensitive text is only shown in this tab. Clear the form when finished.</p>
        : <div className="wb-actions">
          <Clipboard value={result} label="Copy encrypted message" onNotice={setNotice} />
          <button type="button" className="button" onClick={() => { save('paperclip-encrypted.txt', result); setNotice('Download started.'); }}>
            <Download aria-hidden /> Download encrypted message
          </button>
        </div>}
    </section>}
    <span className="security-status" role="status">{notice}</span>
  </div>;
}

const SAMPLE_TOKEN = 'eyJhbGciOiJub25lIn0.eyJzdWIiOiJzYW1wbGUiLCJpYXQiOjE3MDAwMDAwMDB9.';
function JwtDecoder() {
  const id = useId();
  const [token, setToken] = useState('');
  const [data, setData] = useState<ReturnType<typeof inspectJwt>>();
  const [error, setError] = useState('');
  function edit(value: string) { setToken(value); setError(''); setData(undefined); }
  function inspect() {
    setError(''); setData(undefined);
    try { setData(inspectJwt(token)); setToken(''); }
    catch (e) { setError(toError(e)); }
  }
  return <div className="security-batch utility-wb">
    <p className="security-alert wb-alert">Decode only. This tool does not verify signatures, claims, issuer, or permissions. Never trust a token based on this result.</p>
    <TextField label="Compact JWT" id={`${id}-token`} className="security-editor" value={token} maxLength={MAX_TOKEN_CHARACTERS} spellCheck={false} autoCapitalize="off"
        autoCorrect="off" autoComplete="off" onValueChange={edit} placeholder="Paste a token you are allowed to inspect…" />
    <div className="wb-actions">
      <button type="button" className="button button-primary" disabled={!token.trim()} onClick={inspect}>Decode token</button>
      <button type="button" className="button button-ghost" onClick={() => edit(SAMPLE_TOKEN)}>Load harmless example</button>
      <button type="button" className="button button-ghost" disabled={!token && !data} onClick={() => edit('')}>Clear all</button>
    </div>
    {error && <p className="security-alert wb-alert" role="alert">{error}</p>}
    {data && <section className="security-result" aria-label="Decoded token">
      <strong>{data.signaturePresent ? 'Signature text present · not verified' : 'No signature text present · not verified'}</strong>
      {data.algorithm && <span className="security-note wb-note">Header claims algorithm: <code>{data.algorithm}</code></span>}
      <div className="security-check-inputs">
        <div className="security-result"><strong>Header</strong><pre className="security-output wb-readout" tabIndex={0}>{data.header}</pre>
          <TextWorkspaceAction name="Token header" value={data.header} format="json" /></div>
        <div className="security-result"><strong>Claims</strong><pre className="security-output wb-readout" tabIndex={0}>{data.claims}</pre>
          <TextWorkspaceAction name="Token claims" value={data.claims} format="json" /></div>
      </div>
      {data.dates.length > 0 && <dl className="security-dates">{data.dates.map(date => <div key={date.name}><dt>{date.name} (unverified)</dt><dd>{date.iso}</dd></div>)}</dl>}
      <p className="security-note wb-note">The original token was cleared. Do not share these claims if they contain personal information.</p>
    </section>}
  </div>;
}

function UrlCleaner() {
  const id = useId();
  const [source, setSource] = useState('');
  const [result, setResult] = useState<ReturnType<typeof cleanUrl>>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  function edit(value: string) { setSource(value); setResult(undefined); setError(''); setNotice(''); }
  function run() {
    setNotice(''); setResult(undefined); setError('');
    try { setResult(cleanUrl(source)); }
    catch (e) { setError(toError(e)); }
  }
  return <div className="security-batch utility-wb">
    <p className="security-note wb-note">Removes common tracking fields such as <code>utm_*</code> and <code>fbclid</code>. It never opens the link and does not check whether the destination is safe.</p>
    <label className="field" htmlFor={`${id}-url`}>URL
      <input id={`${id}-url`} type="text" inputMode="url" spellCheck={false} maxLength={MAX_URL_CHARACTERS} autoCorrect="off" autoCapitalize="off" autoComplete="off"
        value={source} onChange={event => edit(event.currentTarget.value)} placeholder="https://example.com/article?utm_source=newsletter" />
    </label>
    <div className="wb-actions">
      <button type="button" className="button button-primary" onClick={run} disabled={!source.trim()}>Clean URL</button>
      <button type="button" className="button button-ghost" onClick={() => edit('https://example.com/article?edition=2&utm_source=newsletter&fbclid=example#notes')}>Load example</button>
      <button type="button" className="button button-ghost" onClick={() => edit('')} disabled={!source}>Clear</button>
    </div>
    {error && <p className="security-alert wb-alert" role="alert">{error}</p>}
    {result?.protected && <p className="security-alert wb-alert" role="status">This URL appears to include a signature or private token. It was not changed or copied.</p>}
    {result?.output && <section className="security-result" aria-label="Cleaned URL">
      <strong>{result.removed ? `${result.removed} tracking ${result.removed === 1 ? 'parameter' : 'parameters'} removed` : 'No recognized tracking parameters'}</strong>
      <pre className="security-output wb-readout" tabIndex={0}>{result.output}</pre>
      <TextWorkspaceAction name="Cleaned URL" value={result.output} />
      <div className="wb-actions"><Clipboard value={result.output} label="Copy cleaned URL" onNotice={setNotice} /></div>
    </section>}
    <span className="security-status" role="status">{notice}</span>
  </div>;
}

export default function SecurityBatchTool({ toolId, files }: Props) {
  switch (toolId) {
    case 'file-hash': return <Checksum incoming={files?.[0]} />;
    case 'encrypt-text': return <CryptoText key={toolId} decrypt={false} incoming={files?.[0]} />;
    case 'decrypt-text': return <CryptoText key={toolId} decrypt incoming={files?.[0]} />;
    case 'jwt-decoder': return <JwtDecoder />;
    case 'url-cleaner': return <UrlCleaner />;
    default: return <p className="empty-state">This security tool could not be found.</p>;
  }
}
