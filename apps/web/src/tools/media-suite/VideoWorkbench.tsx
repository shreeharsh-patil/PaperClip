import { useEffect, useRef, useState } from 'react'
import { drawVideoFrame, readDuration, recordVideo, seekVideo, suggestedBitrate, videoPlan, type VideoEditId, type VideoOptions } from './video-core'
import { encodeGifFrames, type GifFrame } from '../image-suite/gif-core'

type Props = { toolId: string; files?: File[] }
type VideoDetails = { name: string; width: number; height: number; duration: number; size: number }
const edits = new Set(['video-trim', 'video-speed', 'video-rotate', 'video-crop', 'video-resize', 'video-compress', 'video-converter', 'mute-video'])
const frameTools = new Set(['video-frames', 'video-thumbnails'])

export default function VideoWorkbench({ toolId, files }: Props) {
  const [selected, setSelected] = useState<File | undefined>(() => files?.[0])
  const [details, setDetails] = useState<VideoDetails>()
  const [inputUrl, setInputUrl] = useState('')
  const [resultUrl, setResultUrl] = useState('')
  const [resultName, setResultName] = useState('')
  const [resultBytes, setResultBytes] = useState(0)
  const [freeze, setFreeze] = useState(0)
  const [shots, setShots] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [start, setStart] = useState('0')
  const [end, setEnd] = useState('')
  const [speed, setSpeed] = useState('1.25')
  const [width, setWidth] = useState('')
  const [height, setHeight] = useState('')
  const [keepAspect, setKeepAspect] = useState(true)
  const [aspect, setAspect] = useState('1:1')
  const [rotation, setRotation] = useState('90')
  const [flip, setFlip] = useState('none')
  const [bitrate, setBitrate] = useState('2')
  const [format, setFormat] = useState<'webm' | 'mp4'>('webm')
  const [time, setTime] = useState('0')
  const [count, setCount] = useState('4')
  const [gifFps, setGifFps] = useState('8')
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const controller = useRef<AbortController | null>(null)

  useEffect(() => { if (files?.length) setSelected(files[0]) }, [files])
  useEffect(() => {
    controller.current?.abort()
    setDetails(undefined); setInputUrl(''); setShots([]); setError(''); setBusy(false); setProgress(0)
    if (!selected) return
    const url = URL.createObjectURL(selected)
    const video = document.createElement('video')
    let active = true
    videoRef.current = video
    video.preload = 'auto'
    video.onloadeddata = async () => {
      video.onloadeddata = null
      const duration = await readDuration(video).catch(() => NaN)
      if (!active) return
      if (!Number.isFinite(duration) || duration <= 0 || !video.videoWidth || !video.videoHeight) { setError('Could not read this video’s dimensions or duration.'); return }
      setDetails({ name: selected.name, width: video.videoWidth, height: video.videoHeight, duration, size: selected.size })
      // The starting GIF settings must fit the encoder's 20-million-pixel budget, including for tall phone videos.
      const gifFrames = Math.ceil(Math.min(duration, 10) * 8)
      const initialWidth = toolId === 'video-to-gif' ? Math.max(1, Math.min(video.videoWidth, 480, Math.floor(Math.sqrt(19_000_000 / gifFrames * video.videoWidth / video.videoHeight)))) : video.videoWidth
      setBitrate(String(suggestedBitrate(toolId, selected.size, duration)))
      setInputUrl(url); setWidth(String(initialWidth)); setHeight(String(Math.max(1, Math.round(video.videoHeight * initialWidth / video.videoWidth)))); setStart('0'); setEnd(String(toolId === 'video-to-gif' ? Math.min(duration, 10) : duration)); setTime('0')
    }
    video.onerror = () => { if (active) setError('The browser could not decode this video file.') }
    video.src = url
    return () => { active = false; controller.current?.abort(); video.pause(); video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url); if (videoRef.current === video) videoRef.current = null }
  }, [selected, toolId])
  useEffect(() => () => { if (resultUrl) URL.revokeObjectURL(resultUrl) }, [resultUrl])
  useEffect(() => { setResultUrl(''); setResultName(''); setResultBytes(0); setFreeze(0) }, [selected, toolId])

  const extract = async () => {
    const video = videoRef.current
    if (!video || !details) return
    setBusy(true); setError(''); setShots([])
    try {
      const n = toolId === 'video-thumbnails' ? Number(count) : 1
      if (!Number.isInteger(n) || n < 1 || n > 20) throw new Error('Choose between 1 and 20 frames.')
      const at = Number(time)
      if (toolId === 'video-frames' && (!Number.isFinite(at) || at < 0 || at > details.duration)) throw new Error('Choose a time within the video.')
      const canvas = document.createElement('canvas')
      // Keep native resolution up to 4K; larger sources are scaled to fit the canvas limits.
      const scale = Math.min(1, 4096 / details.width, 4096 / details.height, Math.sqrt(8_294_400 / (details.width * details.height)))
      canvas.width = Math.max(1, Math.floor(details.width * scale))
      canvas.height = Math.max(1, Math.floor(details.height * scale))
      const opts: VideoOptions = { start: 0, end: details.duration, speed: 1, width: canvas.width, height: canvas.height, aspect: 'original', rotation: 0, flip: 'none', bitrate: 2_000_000, format: 'webm' }
      const plan = videoPlan('video-resize', details.width, details.height, details.duration, opts)
      const frames: string[] = []
      for (let i = 0; i < n; i++) {
        const target = toolId === 'video-frames' ? at : details.duration * (i + 0.5) / n
        await seekVideo(video, Math.min(target, Math.max(0, details.duration - 0.001)))
        drawVideoFrame(video, canvas, plan)
        frames.push(canvas.toDataURL('image/png'))
      }
      setShots(frames)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not extract frames.') }
    finally { setBusy(false) }
  }

  const exportVideo = async () => {
    const video = videoRef.current
    if (!video || !details || busy) return
    setError(''); setBusy(true); setProgress(0); setResultUrl('')
    const active = new AbortController()
    controller.current = active
    const renderVideo = document.createElement('video')
    try {
      const options: VideoOptions = { start: Number(start), end: Number(end), speed: Number(speed), width: Number(width), height: Number(height), aspect, rotation: Number(rotation), flip, bitrate: Number(bitrate) * 1_000_000, format }
      const plan = videoPlan(toolId as VideoEditId, details.width, details.height, details.duration, options)
      renderVideo.preload = 'auto'
      await new Promise<void>((resolve, reject) => {
        renderVideo.onloadeddata = () => resolve()
        renderVideo.onerror = () => reject(new Error('The browser could not open the video for export.'))
        renderVideo.src = video.currentSrc || video.src
      })
      const { blob, freezeMs = 0 } = await recordVideo(renderVideo, plan, active.signal, setProgress)
      if (!active.signal.aborted) {
        setFreeze(freezeMs > 700 ? freezeMs : 0)
        setResultUrl(URL.createObjectURL(blob)); setResultBytes(blob.size)
        setResultName(`${details.name.replace(/\.[^.]+$/, '') || 'video'}-${toolId}.${format}`)
      }
    } catch (cause) { if (!active.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not export this video.') }
    finally { renderVideo.pause(); renderVideo.removeAttribute('src'); renderVideo.load(); if (controller.current === active) { controller.current = null; setBusy(false) } }
  }

  const exportGif = async () => {
    const video = videoRef.current
    if (!video || !details || busy) return
    setError(''); setBusy(true); setProgress(0); setResultUrl('')
    const active = new AbortController()
    controller.current = active
    try {
      const from = Number(start), to = Number(end), fps = Number(gifFps), outputWidth = Number(width)
      if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || from >= to || to > details.duration) throw new Error('Choose a valid range within the video.')
      if (!Number.isInteger(fps) || fps < 1 || fps > 20) throw new Error('Choose a frame rate between 1 and 20 fps.')
      const outputHeight = Math.max(1, Math.round(details.height * outputWidth / details.width))
      const frameCount = Math.ceil((to - from) * fps)
      if (!Number.isInteger(outputWidth) || outputWidth < 1 || outputWidth > 1024 || frameCount < 1 || frameCount > 100 || outputWidth * outputHeight * frameCount > 20_000_000) throw new Error('Choose a smaller width or shorter range. GIFs support up to 100 frames and 20 million total pixels.')
      const canvas = document.createElement('canvas')
      canvas.width = outputWidth; canvas.height = outputHeight
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) throw new Error('Canvas rendering is unavailable in this browser.')
      const frames: GifFrame[] = []
      for (let i = 0; i < frameCount; i++) {
        if (active.signal.aborted) throw new Error('GIF export was cancelled.')
        await seekVideo(video, Math.min(from + i / fps, Math.max(0, details.duration - 0.001)))
        context.drawImage(video, 0, 0, outputWidth, outputHeight)
        const frameStartMs = Math.round(i / fps * 100) * 10
        const frameEndMs = Math.round(Math.min((i + 1) / fps, to - from) * 100) * 10
        frames.push({ rgba: context.getImageData(0, 0, outputWidth, outputHeight).data, delay: Math.max(20, frameEndMs - frameStartMs) })
        setProgress((i + 1) / frameCount)
      }
      const bytes = encodeGifFrames(outputWidth, outputHeight, frames)
      if (!active.signal.aborted) {
        const blob = new Blob([Uint8Array.from(bytes)], { type: 'image/gif' })
        setResultUrl(URL.createObjectURL(blob)); setResultBytes(blob.size)
        setResultName(`${details.name.replace(/\.[^.]+$/, '') || 'video'}.gif`)
      }
    } catch (cause) { if (!active.signal.aborted) setError(cause instanceof Error ? cause.message : 'Could not export this GIF.') }
    finally { if (controller.current === active) { controller.current = null; setBusy(false) } }
  }

  if (toolId === 'gif-maker-media') {
    return <p role="status">GIF creation is not available yet in this workspace.</p>
  }
  return <section className="form-stack" aria-label="Video workspace">
    <label className="field">Choose video file<input type="file" accept="video/*,.mp4,.webm,.mov" onChange={event => setSelected(event.currentTarget.files?.[0])} /></label>
    {details && <div className="utility-stats">
      <div><span>File</span><strong>{details.name}</strong></div><div><span>Resolution</span><strong>{details.width} × {details.height} px</strong></div>
      <div><span>Duration</span><strong>{details.duration.toFixed(2)} s</strong></div><div><span>Size</span><strong>{(details.size / 1024 / 1024).toFixed(2)} MiB</strong></div>
      {toolId === 'video-inspector' && <><div><span>Type</span><strong>{selected?.type || 'Unknown'}</strong></div><div><span>Average bitrate</span><strong>{(details.size * 8 / details.duration / 1_000_000).toFixed(2)} Mbps</strong></div><div><span>Aspect ratio</span><strong>{(details.width / details.height).toFixed(2)}:1</strong></div></>}
    </div>}
    {inputUrl && <video controls src={inputUrl} style={{ maxWidth: '100%', maxHeight: 320 }} />}
    {toolId === 'video-frames' && <label className="field">Time (seconds)<input type="number" min="0" max={details?.duration} step="any" value={time} onChange={event => setTime(event.currentTarget.value)} /></label>}
    {toolId === 'video-thumbnails' && <label className="field">Number of frames<input type="number" min="1" max="20" step="1" value={count} onChange={event => setCount(event.currentTarget.value)} /></label>}
    {frameTools.has(toolId) && <button type="button" className="button button-primary" disabled={!details || busy} onClick={() => void extract()}>{busy ? 'Extracting…' : 'Extract frames'}</button>}
    {(toolId === 'video-trim' || toolId === 'video-to-gif') && <><label className="field">Start (seconds)<input type="number" min="0" step="any" value={start} onChange={e => setStart(e.currentTarget.value)} /></label><label className="field">End (seconds)<input type="number" min="0" step="any" value={end} onChange={e => setEnd(e.currentTarget.value)} /></label></>}
    {toolId === 'video-to-gif' && <><label className="field">Width (pixels)<input type="number" min="1" max="1024" value={width} onChange={e => setWidth(e.currentTarget.value)} /></label><label className="field">Frames per second<input type="number" min="1" max="20" value={gifFps} onChange={e => setGifFps(e.currentTarget.value)} /></label><div className="button-row"><button type="button" className="button button-primary" disabled={!details || busy} onClick={() => void exportGif()}>{busy ? `Creating GIF ${Math.round(progress * 100)}%` : 'Create GIF'}</button>{busy && <button type="button" className="button" onClick={() => controller.current?.abort()}>Cancel</button>}</div></>}
    {toolId === 'video-speed' && <label className="field">Speed ({speed}×)<input type="range" min="0.25" max="4" step="0.05" value={speed} onChange={e => setSpeed(e.currentTarget.value)} /></label>}
    {toolId === 'video-rotate' && <><label className="field">Rotation<select value={rotation} onChange={e => setRotation(e.currentTarget.value)}><option value="0">None</option><option value="90">90° clockwise</option><option value="180">180°</option><option value="270">270° clockwise</option></select></label><label className="field">Flip<select value={flip} onChange={e => setFlip(e.currentTarget.value)}><option value="none">None</option><option value="horizontal">Horizontal</option><option value="vertical">Vertical</option></select></label></>}
    {toolId === 'video-crop' && <label className="field">Center crop<select value={aspect} onChange={e => setAspect(e.currentTarget.value)}><option value="1:1">1:1</option><option value="9:16">9:16</option><option value="4:5">4:5</option><option value="16:9">16:9</option><option value="original">Original</option></select></label>}
    {toolId === 'video-resize' && <><label className="field">Width (pixels)<input type="number" min="1" value={width} onChange={e => { const value = e.currentTarget.value; setWidth(value); if (keepAspect && details && Number(value) > 0) setHeight(String(Math.max(1, Math.round(Number(value) * details.height / details.width)))) }} /></label><label className="field">Height (pixels)<input type="number" min="1" value={height} onChange={e => { const value = e.currentTarget.value; setHeight(value); if (keepAspect && details && Number(value) > 0) setWidth(String(Math.max(1, Math.round(Number(value) * details.width / details.height)))) }} /></label>
      <label style={{ display: 'flex', alignItems: 'center', gap: '.5rem' }}><input type="checkbox" checked={keepAspect} onChange={e => setKeepAspect(e.currentTarget.checked)} /> Keep aspect ratio</label></>}
    {edits.has(toolId) && <>
      <label className="field">Video bitrate (Mbps)<input type="number" min="0.1" max="30" step="0.1" value={bitrate} onChange={e => setBitrate(e.currentTarget.value)} /></label>
      <label className="field">Output format<select value={format} onChange={e => setFormat(e.currentTarget.value as 'webm' | 'mp4')}><option value="webm">WebM</option><option value="mp4">MP4 (when supported)</option></select></label>
      <p className="muted">The video is re-encoded in your browser in real time, so keep this tab visible until it finishes. On a busy device the picture can freeze, so play the result before you replace your original. {toolId === 'mute-video' ? 'The audio track is left out of the export.' : 'Audio is kept.'}</p>
      <div className="button-row"><button type="button" className="button button-primary" disabled={!details || busy} onClick={() => void exportVideo()}>{busy ? `Processing ${Math.round(progress * 100)}%` : 'Export video'}</button>{busy && <button type="button" className="button" onClick={() => controller.current?.abort()}>Cancel</button>}</div>
    </>}
    {error && <p role="alert">{error}</p>}
    {shots.length > 0 && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '.65rem' }}>{shots.map((src, i) => <a key={i} href={src} download={`frame-${i + 1}.png`}><img src={src} alt={`Frame ${i + 1}`} /></a>)}</div>}
    {resultUrl && <div className="form-stack">{freeze > 0 && <p className="intake-error" role="alert">The picture freezes for {(freeze / 1000).toFixed(1)} seconds in this export because the computer couldn’t keep up. Close other tabs or choose a smaller size, then export again.</p>}<p role="status">{resultName.endsWith('.gif') ? 'GIF' : 'Video'} ready · {(resultBytes / 1024 / 1024).toFixed(2)} MiB{toolId === 'video-compress' && details ? resultBytes < details.size ? ` · ${Math.round((1 - resultBytes / details.size) * 100)}% smaller than the original` : ' · not smaller than the original. Lower the bitrate, or keep your original file.' : ''}</p>{resultName.endsWith('.gif') ? <img src={resultUrl} alt="GIF preview" style={{ maxWidth: '100%', maxHeight: 320 }} /> : <video controls src={resultUrl} style={{ maxWidth: '100%', maxHeight: 320 }} />}<a className="button" href={resultUrl} download={resultName}>Download {resultName}</a></div>}
  </section>
}
