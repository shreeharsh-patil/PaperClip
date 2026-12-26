import '../utility-workbench.css'
import { useEffect, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Download, Mic, Play, Square, Video, X } from 'lucide-react'
import VideoWorkbench from './VideoWorkbench'
import GifTool from '../image-suite/GifTool'
import { changeSpeed, computeChannelsSpectrogram, DTMF_FREQS, joinAudio, MAX_SAMPLES, removeSilence, swapChannels, synthBinaural, synthDtmf, synthSweep, waveformPeaks } from './audio-suite-core'
import { addWebmDuration } from './webm-duration'
import { decodeWithBrowser, sniffSampleRate } from '../audio-batch/engine'

function encodeWavPcm16(channels: Float32Array[], sampleRate: number): Blob {
  const numChannels = channels.length
  const length = channels[0].length
  const buffer = new ArrayBuffer(44 + length * numChannels * 2)
  const view = new DataView(buffer)
  const writeStr = (off: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)) }
  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + length * numChannels * 2, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, numChannels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * numChannels * 2, true)
  view.setUint16(32, numChannels * 2, true)
  view.setUint16(34, 16, true)
  writeStr(36, 'data')
  view.setUint32(40, length * numChannels * 2, true)
  let offset = 44
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const s = Math.max(-1, Math.min(1, channels[ch][i]))
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true)
      offset += 2
    }
  }
  return new Blob([buffer], { type: 'audio/wav' })
}

function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const RECORDER_TOOLS = new Set(['voice-recorder', 'webcam-recorder', 'screen-recorder'])
const SYNTH_TOOLS = new Set(['binaural-beats', 'dtmf-generator', 'frequency-sweep'])
const VIDEO_TOOLS = new Set([
  'video-inspector', 'video-frames', 'video-thumbnails', 'video-trim', 'video-speed',
  'video-rotate', 'video-crop', 'video-resize', 'video-compress', 'video-converter',
  'mute-video', 'video-to-gif',
])

const channelsOf = (audio: AudioBuffer) => Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i))
const baseName = (file: File) => file.name.replace(/\.[^.]+$/, '').slice(0, 90) || 'audio'
const messageOf = (cause: unknown, fallback: string) => cause instanceof Error && cause.message ? cause.message : fallback

function SynthTool({ toolId }: { toolId: string }) {
  const [base, setBase] = useState('200')
  const [beat, setBeat] = useState('10')
  const [end, setEnd] = useState('1200')
  const [seconds, setSeconds] = useState('3')
  const [keys, setKeys] = useState('')
  const [playing, setPlaying] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const player = useRef<AudioContext | null>(null)
  useEffect(() => () => { void player.current?.close() }, [])

  const number = (value: string) => value.trim() === '' ? NaN : Number(value)
  const render = (sequence = keys): Float32Array[] => toolId === 'dtmf-generator' ? synthDtmf(sequence)
    : toolId === 'binaural-beats' ? synthBinaural(number(base), number(beat), number(seconds))
      : synthSweep(number(base), number(end), number(seconds))
  const describe = (sequence = keys) => toolId === 'dtmf-generator' ? `${sequence} (${[...sequence].map(key => DTMF_FREQS[key.toUpperCase()]?.join(' + ')).filter(Boolean).slice(0, 3).join(', ')}${sequence.length > 3 ? '…' : ''} Hz)`
    : toolId === 'binaural-beats' ? `${number(base)} Hz left, ${number(base) + number(beat)} Hz right`
      : `${number(base)} Hz to ${number(end)} Hz`
  const stop = () => { void player.current?.close(); player.current = null; setPlaying(false) }
  const play = async (sequence = keys) => {
    stop(); setError(''); setStatus('')
    try {
      const channels = render(sequence)
      const context = new AudioContext({ sampleRate: 44_100 })
      player.current = context
      await context.resume()
      if (player.current !== context) return
      const buffer = context.createBuffer(channels.length, channels[0].length, 44_100)
      channels.forEach((channel, i) => buffer.copyToChannel(Float32Array.from(channel), i))
      const source = context.createBufferSource()
      source.buffer = buffer
      source.connect(context.destination)
      source.onended = () => { if (player.current === context) stop() }
      source.start()
      setPlaying(true)
      setStatus(`Playing ${describe(sequence)}.`)
    } catch (cause) { stop(); setError(messageOf(cause, 'Could not play this tone.')) }
  }
  const exportWav = () => {
    setError(''); setStatus('')
    try {
      const channels = render()
      downloadBlob(encodeWavPcm16(channels, 44_100), `${toolId}.wav`)
      setStatus(`Exported ${toolId}.wav (${(channels[0].length / 44_100).toFixed(2)} s, 44.1 kHz ${channels.length === 2 ? 'stereo' : 'mono'}).`)
    } catch (cause) { setError(messageOf(cause, 'Could not export this tone.')) }
  }
  return <div className="form-stack">
    {toolId === 'dtmf-generator' ? <>
      <div role="group" aria-label="Telephone keypad" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '.5rem', maxWidth: 320 }}>
        {['1', '2', '3', 'A', '4', '5', '6', 'B', '7', '8', '9', 'C', '*', '0', '#', 'D'].map(key => (
          <button key={key} type="button" className="button" aria-label={`Key ${key}`} onClick={() => { setKeys(value => (value + key).slice(0, 100)); void play(key) }}>{key}</button>
        ))}
      </div>
      <label className="field">Keys to dial<input type="text" inputMode="tel" autoComplete="off" maxLength={140} value={keys} placeholder="555 0123" onChange={e => setKeys(e.target.value)} /></label>
    </> : <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '.75rem' }}>
      <label className="field">{toolId === 'binaural-beats' ? 'Base frequency (Hz)' : 'Start frequency (Hz)'}<input type="number" min={20} max={20000} step="any" value={base} onChange={e => setBase(e.target.value)} /></label>
      {toolId === 'binaural-beats'
        ? <label className="field">Beat offset (Hz)<input type="number" min={0.1} max={40} step="any" value={beat} onChange={e => setBeat(e.target.value)} /></label>
        : <label className="field">End frequency (Hz)<input type="number" min={20} max={20000} step="any" value={end} onChange={e => setEnd(e.target.value)} /></label>}
      <label className="field">Duration (seconds)<input type="number" min={0.1} max={300} step="any" value={seconds} onChange={e => setSeconds(e.target.value)} /></label>
    </div>}
    {toolId === 'binaural-beats' && <p className="muted">Wear headphones. Each ear gets its own tone; over speakers the tones mix in the air and the effect is lost.</p>}
    {error && <p className="intake-error" role="alert">{error}</p>}
    <div className="button-row">
      {playing ? <button type="button" className="button button-primary" onClick={() => { stop(); setStatus('') }}><Square size={15} /> Stop</button>
        : <button type="button" className="button button-primary" onClick={() => void play()}><Play size={15} /> {toolId === 'dtmf-generator' ? 'Dial keys' : 'Preview tone'}</button>}
      <button type="button" className="button" onClick={exportWav}><Download size={15} /> Export WAV</button>
      {toolId === 'dtmf-generator' && <button type="button" className="button" disabled={!keys} onClick={() => { setKeys(''); setStatus(''); setError('') }}>Clear keys</button>}
    </div>
    {status && <p className="muted" role="status">{status}</p>}
  </div>
}

function recordingError(cause: unknown, screen: boolean) {
  const name = cause instanceof DOMException ? cause.name : ''
  if (name === 'NotAllowedError') return screen ? 'Screen sharing was cancelled or blocked. Start again and choose what to share.' : 'Permission was blocked. Allow microphone or camera access for this site in your browser, then try again.'
  if (name === 'NotFoundError') return 'No matching microphone or camera was found on this device.'
  if (name === 'NotReadableError') return 'The device is in use by another app. Close it and try again.'
  return messageOf(cause, 'Recording is unavailable on this device.')
}

function RecorderTool({ toolId }: { toolId: string }) {
  const [recording, setRecording] = useState(false)
  const [starting, setStarting] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [result, setResult] = useState<{ url: string; blob: Blob; name: string }>()
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const recorder = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const alive = useRef(true)
  const live = useRef<HTMLVideoElement>(null)
  const voice = toolId === 'voice-recorder', screen = toolId === 'screen-recorder'

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false; streamRef.current?.getTracks().forEach(track => track.stop()) }
  }, [])
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url) }, [result])
  useEffect(() => {
    if (!recording) return
    if (live.current) live.current.srcObject = streamRef.current
    const started = Date.now()
    setSeconds(0)
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 500)
    return () => clearInterval(timer)
  }, [recording])

  const start = async () => {
    setError(''); setStatus(''); setStarting(true)
    let stream: MediaStream | undefined
    try {
      if (!navigator.mediaDevices || typeof MediaRecorder === 'undefined' || (screen && !navigator.mediaDevices.getDisplayMedia)) throw new Error(`This browser cannot record ${screen ? 'the screen' : 'from this device'}. Recording also needs HTTPS or localhost.`)
      stream = screen ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
        : await navigator.mediaDevices.getUserMedia({ audio: true, video: toolId === 'webcam-recorder' })
      const source = stream
      if (!alive.current) { source.getTracks().forEach(track => track.stop()); return }
      const chunks: BlobPart[] = []
      const active = new MediaRecorder(source)
      let startedAt = 0
      active.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      active.onerror = () => { setError('The browser stopped this recording because of an encoder error.') }
      active.onstop = () => {
        const durationMs = performance.now() - startedAt
        source.getTracks().forEach(track => track.stop())
        void (async () => {
          const type = active.mimeType || (voice ? 'audio/webm' : 'video/webm')
          const blob = await addWebmDuration(new Blob(chunks, { type }), durationMs)
          if (!alive.current) return
          setRecording(false)
          if (!blob.size) { setError('Nothing was recorded. Try again.'); return }
          const extension = type.includes('mp4') ? voice ? 'm4a' : 'mp4' : type.includes('ogg') ? 'ogg' : 'webm'
          setResult({ url: URL.createObjectURL(blob), blob, name: `${toolId}.${extension}` })
          setStatus(`Recorded ${(durationMs / 1000).toFixed(1)} s, ${(blob.size / 1024).toFixed(1)} KiB. It has not left this tab.`)
        })()
      }
      // The browser's own "Stop sharing" bar ends the picture while audio may keep running.
      source.getVideoTracks()[0]?.addEventListener('ended', () => { if (active.state !== 'inactive') active.stop() })
      streamRef.current = source
      recorder.current = active
      startedAt = performance.now()
      active.start(1000)
      setResult(undefined)
      setRecording(true)
    } catch (cause) {
      stream?.getTracks().forEach(track => track.stop())
      if (alive.current) setError(recordingError(cause, screen))
    } finally { if (alive.current) setStarting(false) }
  }
  const saveWav = async () => {
    if (!result) return
    setError('')
    try {
      const audio = await decodeWithBrowser(await result.blob.arrayBuffer())
      downloadBlob(encodeWavPcm16(channelsOf(audio), audio.sampleRate), 'voice-recorder.wav')
    } catch (cause) { setError(messageOf(cause, 'Could not convert this recording to WAV.')) }
  }
  const frame = { maxWidth: '100%', borderRadius: 8, border: '1px solid var(--line-mid)' }
  return <div className="form-stack">
    {screen && <p className="muted">Your browser asks what to share. Sound is recorded only if you turn on audio sharing in that dialog; the microphone is not recorded.</p>}
    {error && <p className="intake-error" role="alert">{error}</p>}
    <div className="button-row">
      {recording ? <button type="button" className="button button-primary" onClick={() => { if (recorder.current?.state !== 'inactive') recorder.current?.stop() }}><Square size={15} /> Stop recording</button>
        : <button type="button" className="button button-primary" disabled={starting} onClick={() => void start()}>{voice ? <Mic size={15} /> : <Video size={15} />} {starting ? 'Waiting for permission…' : result ? 'Record again' : 'Start recording'}</button>}
      {result && <a className="button" href={result.url} download={result.name}><Download size={15} /> Download recording</a>}
      {result && voice && <button type="button" className="button" onClick={() => void saveWav()}><Download size={15} /> Download WAV</button>}
    </div>
    {recording && <p className="muted" role="timer">Recording {String(Math.floor(seconds / 60)).padStart(2, '0')}:{String(seconds % 60).padStart(2, '0')}</p>}
    {recording && !voice && <video ref={live} autoPlay muted playsInline aria-label="Live preview" style={frame} />}
    {status && <p className="muted" role="status">{status}</p>}
    {result && (voice ? <audio controls src={result.url} aria-label="Recording" style={{ width: '100%' }} /> : <video controls src={result.url} aria-label="Recording" style={frame} />)}
  </div>
}

/** Runs off the main thread, because several minutes of audio would otherwise freeze the page. */
function stretch(kind: 'tempo' | 'pitch', channels: Float32Array[], amount: number, rate: number): Promise<Float32Array[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./stretch.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (event: MessageEvent<{ output?: Float32Array[]; error?: string }>) => {
      worker.terminate()
      if (event.data.output) resolve(event.data.output)
      else reject(new Error(event.data.error))
    }
    worker.onerror = () => { worker.terminate(); reject(new Error('The audio processor could not start.')) }
    worker.postMessage({ kind, channels, amount, rate })
  })
}

export default function MediaSuiteTool({ toolId, files: incoming }: { toolId: string; files?: File[] }) {
  const [files, setFiles] = useState<File[]>(incoming ?? [])
  const [speed, setSpeed] = useState(1.25)
  const [semitones, setSemitones] = useState(3)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [meta, setMeta] = useState<[string, string][]>([])
  const [threshold, setThreshold] = useState('-40')
  const [minSilence, setMinSilence] = useState('0.2')
  const [processing, setProcessing] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => { if (incoming?.length) setFiles(incoming) }, [incoming])
  // Results describe the previous selection, so clear them whenever the files change.
  useEffect(() => { setMeta([]); setStatus(''); setError('') }, [files])

  if (SYNTH_TOOLS.has(toolId)) return <SynthTool key={toolId} toolId={toolId} />
  if (RECORDER_TOOLS.has(toolId)) return <RecorderTool key={toolId} toolId={toolId} />
  if (toolId === 'gif-maker-media') return <GifTool mode="gif-maker" incoming={incoming} />
  if (VIDEO_TOOLS.has(toolId)) return <VideoWorkbench key={toolId} toolId={toolId} files={incoming} />

  if (!['audio-converter', 'audio-joiner', 'audio-speed', 'audio-tempo', 'audio-pitch', 'audio-spectrogram', 'audio-waveform', 'extract-audio', 'remove-silence', 'stereo-to-mono'].includes(toolId)) {
    return <p role="status">This audio operation is not available yet.</p>
  }

  // Audio processing tools (decodeAudioData -> waveform / WAV export)
  const processAudio = async () => {
    if (!files.length) { setError('Choose an audio or video file first.'); return }
    if (toolId === 'audio-joiner' && files.length < 2) { setError('Choose at least two audio files.'); return }
    if (files.reduce((total, file) => total + file.size, 0) > 128 * 1024 * 1024) { setError('Choose files totaling no more than 128 MiB.'); return }
    setError(''); setStatus(''); setProcessing(true)
    // Let the busy state paint before the synchronous signal processing starts.
    await new Promise(resolve => setTimeout(resolve, 30))
    try {
      const sources = toolId === 'audio-joiner' ? files : files.slice(0, 1)
      const buffers: ArrayBuffer[] = []
      for (const file of sources) {
        if (!file.size) throw new Error(`${file.name} is empty.`)
        buffers.push(await file.arrayBuffer())
      }
      // Joined clips need one common rate: use the highest so no clip loses detail.
      const rates = buffers.map(buffer => sniffSampleRate(buffer))
      const rate = rates.some(value => value === undefined) ? sources.length > 1 ? 48_000 : undefined : Math.max(...rates as number[])
      const decodedFiles: AudioBuffer[] = []
      let totalSamples = 0
      for (const [index, buffer] of buffers.entries()) {
        let decoded: AudioBuffer
        try { decoded = await decodeWithBrowser(buffer, rate) }
        catch (cause) { throw new Error(sources.length > 1 ? `${sources[index].name}: ${messageOf(cause, 'could not be decoded.')}` : messageOf(cause, 'Could not decode this file.')) }
        totalSamples += decoded.length * decoded.numberOfChannels
        if (decoded.numberOfChannels > 2 || totalSamples > MAX_SAMPLES) throw new Error('Use mono or stereo audio totaling up to 40 million samples (about 7 minutes of 48 kHz stereo).')
        decodedFiles.push(decoded)
      }
      const decoded = decodedFiles[0]
      const sr = decoded.sampleRate
      const sourceChannels = channelsOf(decoded)
      const native = rates[0] !== undefined && rates[0] === sr
      setMeta([[native ? 'Source sample rate' : 'Decoded sample rate', `${sr} Hz`], ['Source channels', String(decoded.numberOfChannels)], ['Source duration', `${decoded.duration.toFixed(2)} s`],
        ...(toolId === 'audio-spectrogram' ? [['Frequency range', `0 to ${sr / 2000} kHz, low at the bottom`]] as [string, string][] : [])])

      if (canvasRef.current) {
        const c = canvasRef.current
        const g = c.getContext('2d')!
        if (toolId === 'audio-spectrogram') {
          const spec = computeChannelsSpectrogram(sourceChannels, 512, c.width)
          const img = g.createImageData(c.width, c.height)
          for (let x = 0; x < c.width; x++) {
            const col = Math.min(spec.columns - 1, Math.floor((x / c.width) * spec.columns))
            for (let y = 0; y < c.height; y++) {
              const bin = Math.min(spec.bins - 1, Math.floor(((c.height - 1 - y) / c.height) * spec.bins))
              const v = spec.data[col * spec.bins + bin] ?? 0
              const idx = (y * c.width + x) * 4
              // Clean Paperclip slate-to-cobalt-to-cyan spectrogram ramp
              img.data[idx] = Math.round(15 + v * 235)
              img.data[idx + 1] = Math.round(23 + v * 165)
              img.data[idx + 2] = Math.round(42 + Math.min(1, v * 1.4) * 213)
              img.data[idx + 3] = 255
            }
          }
          g.putImageData(img, 0, 0)
        } else {
          g.fillStyle = '#f8fafc'; g.fillRect(0, 0, c.width, c.height)
          g.fillStyle = '#1d4ed8'
          // Joined audio is drawn as one waveform; every other tool shows its source.
          const drawn = toolId === 'audio-joiner' ? joinAudio(decodedFiles.map(channelsOf)) : sourceChannels
          const peaks = waveformPeaks(drawn, c.width)
          for (let x = 0; x < c.width; x++) {
            const h = Math.max(2, Math.min(1, peaks[x]) * c.height * 0.9)
            g.fillRect(x, (c.height - h) / 2, 1, h)
          }
        }
      }

      if (toolId !== 'audio-waveform' && toolId !== 'audio-spectrogram') {
        let outCh: Float32Array[] = sourceChannels
        if (toolId === 'stereo-to-mono') {
          outCh = swapChannels(outCh)
        } else if (toolId === 'remove-silence') {
          outCh = removeSilence(outCh, sr, threshold.trim() === '' ? NaN : Number(threshold), minSilence.trim() === '' ? NaN : Number(minSilence))
        } else if (toolId === 'audio-joiner') {
          outCh = joinAudio(decodedFiles.map(channelsOf))
        } else if (toolId === 'audio-speed') {
          outCh = changeSpeed(outCh, speed)
        } else if (toolId === 'audio-tempo') {
          outCh = await stretch('tempo', outCh, speed, sr)
        } else if (toolId === 'audio-pitch') {
          outCh = await stretch('pitch', outCh, semitones, sr)
        }
        setMeta([['Output sample rate', `${sr} Hz`], ['Output channels', String(outCh.length)], ['Output duration', `${(outCh[0].length / sr).toFixed(2)} s`]])
        const wav = encodeWavPcm16(outCh, sr)
        const name = `${baseName(files[0])}-${toolId}.wav`
        downloadBlob(wav, name)
        setStatus(`Downloaded ${name} (${(wav.size / 1024 / 1024).toFixed(2)} MiB, 16-bit WAV).`)
      } else {
        setStatus(`Rendered ${toolId === 'audio-spectrogram' ? 'FFT spectrogram' : 'waveform'} for ${files[0].name}.`)
      }
    } catch (e) {
      setMeta([])
      setError(messageOf(e, 'Could not process this audio file.'))
    } finally {
      setProcessing(false)
    }
  }

  return (
    <div className="form-stack">
      <label className="field">{toolId === 'audio-joiner' ? 'Add audio files to join' : 'Choose audio or video file'}<input type="file" accept="audio/*,video/*" multiple={toolId === 'audio-joiner'} onChange={e => {
        const chosen = Array.from(e.target.files ?? [])
        if (toolId === 'audio-joiner') { setFiles(current => [...current, ...chosen]); e.target.value = '' } else setFiles(chosen)
      }} /></label>
      {toolId !== 'audio-joiner' && files.length > 0 && <p className="muted">{files[0].name}</p>}
      {toolId === 'audio-joiner' && files.length > 0 && <ol aria-label="Join order" style={{ display: 'grid', gap: '.4rem', margin: 0, padding: 0, listStyle: 'none' }}>{files.map((file, index) => <li key={index} style={{ display: 'flex', alignItems: 'center', gap: '.4rem' }}>
        <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{index + 1}. {file.name}</span>
        <button type="button" className="button" aria-label={`Move ${file.name} earlier`} disabled={index === 0} onClick={() => setFiles(current => current.map((item, i) => i === index - 1 ? current[index] : i === index ? current[index - 1] : item))}><ArrowUp size={14} aria-hidden /></button>
        <button type="button" className="button" aria-label={`Move ${file.name} later`} disabled={index === files.length - 1} onClick={() => setFiles(current => current.map((item, i) => i === index ? current[index + 1] : i === index + 1 ? current[index] : item))}><ArrowDown size={14} aria-hidden /></button>
        <button type="button" className="button" aria-label={`Remove ${file.name}`} onClick={() => setFiles(current => current.filter((_, i) => i !== index))}><X size={14} aria-hidden /></button>
      </li>)}</ol>}
      {(toolId === 'audio-speed' || toolId === 'audio-tempo') && <label className="field">{toolId === 'audio-tempo' ? `Tempo (${speed}×, pitch preserved)` : `Speed (${speed}×)`}<input type="range" min={0.5} max={2} step={0.05} value={speed} onChange={e => setSpeed(Number(e.target.value))} /></label>}
      {toolId === 'audio-pitch' && <label className="field">Pitch shift ({semitones >= 0 ? `+${semitones}` : semitones} semitones)<input type="range" min={-12} max={12} step={1} value={semitones} onChange={e => setSemitones(Number(e.target.value))} /></label>}
      {toolId === 'remove-silence' && <><label className="field">Silence threshold (dB)<input type="number" min={-80} max={0} value={threshold} onChange={e => setThreshold(e.target.value)} /></label><label className="field">Minimum silence (seconds)<input type="number" min={0.01} max={10} step={0.01} value={minSilence} onChange={e => setMinSilence(e.target.value)} /></label></>}
      {error && <p className="intake-error" role="alert">{error}</p>}
      <div className="button-row"><button type="button" className="button button-primary" disabled={processing} onClick={() => void processAudio()}>{processing ? 'Processing…' : 'Process audio locally'}</button>{(toolId === 'audio-waveform' || toolId === 'audio-spectrogram') && status && <button type="button" className="button" onClick={() => { const canvas = canvasRef.current; if (canvas) canvas.toBlob(blob => { if (blob) downloadBlob(blob, `${toolId}.png`) }, 'image/png') }}>Download PNG</button>}</div>
      {meta.length > 0 && <div className="utility-stats">{meta.map(([k, v]) => <div key={k}><span>{k}</span><strong>{v}</strong></div>)}</div>}
      <canvas ref={canvasRef} width={720} height={180} role="img" aria-label={toolId === 'audio-spectrogram' ? 'Spectrogram, time left to right, low frequencies at the bottom' : 'Waveform, time left to right'} style={{ display: meta.length ? 'block' : 'none', width: '100%', border: '1px solid var(--line-mid)', borderRadius: 8, background: '#f8fafc' }} />
      {status && <p className="muted" role="status">{status}</p>}
    </div>
  )
}
