import '../media/workbench.css'
import { useEffect, useState } from 'react'
import { decodeAudio, defaults, encodeWav, ids, inspect, length, maxBytes, transform, type Id, type Wav } from './engine'

type Props = { toolId: string; files?: File[] }
type Output = { blob: Blob; name: string; clipped: number; duration: number }
const field = 'w-full rounded-lg border border-border bg-background p-2'
const db = (val: number) => val > 0 ? (20 * Math.log10(val)).toFixed(2) + ' dBFS' : '−∞ dBFS'
const titles: Record<Id, string> = {
  'audio-trimmer': 'Trim audio',
  'audio-volume': 'Adjust volume',
  'reverse-audio': 'Reverse audio',
  'audio-fade': 'Apply fades',
  'normalize-audio': 'Normalize peak',
  'audio-inspector': 'Inspect audio',
}

function Download({ output }: { output: Output }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const next = URL.createObjectURL(output.blob)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [output.blob])
  return <div className="pc-media-preview">
    <p className="pc-media-heading"><span>Listen / Output</span><span className="pc-media-spec">PCM16 WAV</span></p>
    <p className="pc-media-file-name">{output.duration.toFixed(3)} s · {output.clipped.toLocaleString()} samples clipped</p>
    {output.clipped > 0 && <p className="text-muted-foreground">Samples above full scale were limited on export. Reduce gain to avoid distortion.</p>}
    {url && <><div className="pc-media-preview-stage pc-media-audio-stage"><audio aria-label="Edited WAV preview" controls preload="none" src={url} /></div>
      <a className="pc-media-download" href={url} download={output.name}>Download edited WAV</a></>}
  </div>
}

function Tool({ id, files }: { id: Id; files?: File[] }) {
  const [selected, setSelected] = useState<File[] | null>(null)
  const [clip, setClip] = useState<{ file: File; wav: Wav }>()
  const [report, setReport] = useState<ReturnType<typeof inspect>>()
  const [output, setOutput] = useState<Output>()
  const [inputError, setInputError] = useState('')
  const [operationError, setOperationError] = useState('')
  const [busy, setBusy] = useState(false)
  const [start, setStart] = useState('0')
  const [end, setEnd] = useState('')
  const [gain, setGain] = useState(String(defaults.gainDb))
  const [fadeIn, setFadeIn] = useState(id === 'audio-trimmer' ? '0' : String(defaults.fadeIn))
  const [fadeOut, setFadeOut] = useState(id === 'audio-trimmer' ? '0' : String(defaults.fadeOut))
  const [target, setTarget] = useState(String(defaults.targetDb))
  const active = selected ?? files ?? []
  const file = active.length === 1 ? active[0] : undefined

  useEffect(() => {
    let current = true
    setClip(undefined); setOutput(undefined); setReport(undefined); setInputError(''); setOperationError('')
    setStart('0'); setEnd('')
    if (!file) { setBusy(false); return }
    if (file.size > maxBytes) { setBusy(false); setInputError('Choose an audio file no larger than 100 MiB.'); return }
    setBusy(true)
    void (async () => {
      try {
        const source = await file.arrayBuffer()
        if (!current) return
        const wav = await decodeAudio(source)
        if (current) setClip({ file, wav })
      } catch (error) {
        if (current) setInputError(error instanceof Error ? error.message : 'This audio file could not be read.')
      } finally {
        if (current) setBusy(false)
      }
    })()
    return () => { current = false }
  }, [file])

  const wav = clip?.file === file ? clip?.wav : undefined
  const seconds = wav ? length(wav) : 0
  const action = () => {
    if (!wav || !file) return
    setOperationError(''); setOutput(undefined); setReport(undefined)
    try {
      if (id === 'audio-inspector') { setReport(inspect(wav)); return }
      const number = (value: string) => value.trim() === '' ? NaN : Number(value)
      const options = {
        start: number(start), end: end.trim() === '' ? undefined : number(end),
        gainDb: number(gain), fadeIn: number(fadeIn), fadeOut: number(fadeOut), targetDb: number(target),
      }
      let edited = transform(id, wav, options)
      if (id === 'audio-trimmer') {
        edited = transform('audio-volume', edited, options)
        edited = transform('audio-fade', edited, options)
      }
      const { bytes, clipped } = encodeWav(edited)
      const base = file.name.replace(/\.[^.]+$/, '').slice(0, 90) || 'audio'
      setOutput({ blob: new Blob([bytes], { type: 'audio/wav' }),
        name: base + '-' + id + '.wav', clipped, duration: length(edited) })
    } catch (error) {
      setOperationError(error instanceof Error ? error.message : 'Could not process this audio file.')
    }
  }
  return <section className="pc-media-workbench" aria-label="Audio workspace">
    <p className="pc-media-heading"><span>01 / Source audio</span><span className="pc-media-spec">AUDIO</span></p>
    <label className="pc-media-source">Audio or video file
      <input className={field} accept="audio/*,video/*,.wav,.mp3,.m4a,.aac,.ogg,.opus,.flac,.mp4,.webm,.mov" type="file"
        onChange={event => { setSelected(Array.from(event.currentTarget.files ?? [])); setOutput(undefined); setReport(undefined) }} />
    </label>
    <p className="pc-media-note">Files stay in your browser. Open WAV, MP3, M4A, OGG or a video's audio track when supported by your browser. Mono or stereo, up to 100 MiB, ten minutes and 40 million total samples (about 7 minutes of 48 kHz stereo). Edited audio is saved as WAV.</p>
    {active.length > 1 && <p role="alert">Choose one audio file from your device to replace the supplied files.</p>}
    {file && <p className="pc-media-file-name">{file.name}{wav && <> · {seconds.toFixed(4)} s · {wav.channels === 1 ? 'mono' : 'stereo'}</>}</p>}
    {id === 'audio-trimmer' && <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1">Start (seconds)<input className={field} type="number" min="0" step="any" value={start} onChange={e => setStart(e.currentTarget.value)} /></label>
      <label className="grid gap-1">End (seconds, optional)<input className={field} type="number" min="0" step="any" value={end}
        placeholder={wav ? seconds.toFixed(4) : 'End of audio'} onChange={e => setEnd(e.currentTarget.value)} /></label>
    </div>}
    {(id === 'audio-volume' || id === 'audio-trimmer') && <label className="grid gap-1">Gain (dB)
      <input className={field} type="number" min="-60" max="24" step="any" value={gain} onChange={e => setGain(e.currentTarget.value)} />
    </label>}
    {(id === 'audio-fade' || id === 'audio-trimmer') && <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1">Fade in (seconds)<input className={field} type="number" min="0" step="any" value={fadeIn} onChange={e => setFadeIn(e.currentTarget.value)} /></label>
      <label className="grid gap-1">Fade out (seconds)<input className={field} type="number" min="0" step="any" value={fadeOut} onChange={e => setFadeOut(e.currentTarget.value)} /></label>
    </div>}
    {id === 'normalize-audio' && <label className="grid gap-1">Peak target (dBFS)
      <input className={field} type="number" min="-24" max="0" step="any" value={target} onChange={e => setTarget(e.currentTarget.value)} />
    </label>}
    <button className="pc-media-primary"
      type="button" disabled={busy || !wav} onClick={action}>{busy ? 'Reading audio…' : titles[id]}</button>
    {(inputError || operationError) && <p role="alert">{inputError || operationError}</p>}
    <div aria-live="polite">
      {output && <Download key={String(output.clipped) + output.duration} output={output} />}
      {report && <div className="pc-media-outputs"><p className="pc-media-heading"><span>File specifications</span></p><dl className="pc-media-data">
        {[
          ['Duration', report.duration.toFixed(4) + ' seconds'],
          [report.encoding === 'Decoded' ? 'Decoded sample rate' : 'Sample rate', report.sampleRate.toLocaleString() + ' Hz'],
          ['Channels', String(report.channels)], ['Frames', report.frames.toLocaleString()],
          ['Encoding', report.encoding === 'Decoded' ? 'Decoded by browser' : report.bits + '-bit ' + report.encoding], ['Peak', db(report.peak)],
          ['RMS', db(report.rms)], ['Samples above full scale', report.over.toLocaleString()],
        ].map(([label, value]) => <div key={label}><dt className="font-medium">{label}</dt><dd>{value}</dd></div>)}
      </dl></div>}
    </div>
  </section>
}

export default function AudioBatchTool({ toolId, files }: Props) {
  if (!(ids as readonly string[]).includes(toolId)) return <p>This audio tool is not available.</p>
  return <Tool key={toolId} id={toolId as Id} files={files} />
}
