import { addWebmDuration, longestFreeze, longestMp4Freeze } from './webm-duration'

export type VideoEditId = 'video-trim' | 'video-speed' | 'video-rotate' | 'video-crop' | 'video-resize' | 'video-compress' | 'video-converter' | 'mute-video'
export type VideoOptions = {
  start: number; end: number; speed: number; width: number; height: number;
  aspect: string; rotation: number; flip: string; bitrate: number; format: 'webm' | 'mp4'
}
export type VideoPlan = {
  start: number; end: number; speed: number; sourceX: number; sourceY: number;
  sourceWidth: number; sourceHeight: number; width: number; height: number; rotation: number;
  flipX: boolean; flipY: boolean; bitrate: number; format: 'webm' | 'mp4'; mute: boolean; audioBitrate?: number
}

/** Calculate exactly which source pixels and time range will be used for export. */
export function videoPlan(id: VideoEditId, sourceWidth: number, sourceHeight: number, duration: number, options: VideoOptions): VideoPlan {
  if (![sourceWidth, sourceHeight, duration].every(Number.isFinite) || sourceWidth < 1 || sourceHeight < 1 || duration <= 0) throw new Error('This video has invalid dimensions or duration.')
  const start = id === 'video-trim' ? options.start : 0
  const end = id === 'video-trim' ? options.end : duration
  const speed = id === 'video-speed' ? options.speed : 1
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end > duration || start >= end) throw new Error('Choose a start and end within the video, with end after start.')
  if (!Number.isFinite(speed) || speed < 0.25 || speed > 4) throw new Error('Speed must be between 0.25× and 4×.')
  let sx = 0, sy = 0, sw = sourceWidth, sh = sourceHeight
  if (id === 'video-crop' && options.aspect !== 'original') {
    const [x, y] = options.aspect.split(':').map(Number)
    if (!x || !y) throw new Error('Choose a valid crop aspect ratio.')
    const aspect = x / y
    if (sw / sh > aspect) { sw = Math.max(1, Math.round(sh * aspect)); sx = Math.floor((sourceWidth - sw) / 2) }
    else { sh = Math.max(1, Math.round(sw / aspect)); sy = Math.floor((sourceHeight - sh) / 2) }
  }
  const rotation = id === 'video-rotate' ? options.rotation : 0
  if (![0, 90, 180, 270].includes(rotation)) throw new Error('Choose a valid rotation.')
  let width = rotation % 180 ? sh : sw, height = rotation % 180 ? sw : sh
  if (id === 'video-resize') { width = options.width; height = options.height }
  if (id === 'video-compress' && width > 1280) { height = Math.round(height * 1280 / width); width = 1280 }
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 4096 || height > 4096 || width * height > 8_294_400) throw new Error('Output dimensions must be whole pixels, at most 4096 per side and 8.3 megapixels.')
  if (!Number.isFinite(options.bitrate) || options.bitrate < 100_000 || options.bitrate > 30_000_000) throw new Error('Video bitrate must be between 0.1 and 30 Mbps.')
  return { start, end, speed, sourceX: sx, sourceY: sy, sourceWidth: sw, sourceHeight: sh, width, height, rotation,
    flipX: id === 'video-rotate' && options.flip === 'horizontal', flipY: id === 'video-rotate' && options.flip === 'vertical',
    bitrate: options.bitrate, format: options.format, mute: id === 'mute-video', audioBitrate: id === 'video-compress' ? 64_000 : undefined }
}

/** Bitrate suggestion based on the file's own average, so exports neither bloat small files nor degrade good ones. */
export function suggestedBitrate(id: string, sizeBytes: number, duration: number): number {
  const source = sizeBytes * 8 / duration / 1_000_000
  const target = id === 'video-compress' ? Math.min(2, source * 0.5) : Math.max(1, source * 1.2)
  const suggestion = Math.min(20, Math.max(0.1, target))
  return Number.isFinite(suggestion) ? Math.round(suggestion * 10) / 10 : 2
}

/** Some recorders omit the duration, which browsers report as Infinity. Seeking past the end makes them measure it. */
export async function readDuration(video: HTMLVideoElement): Promise<number> {
  if (video.duration !== Infinity) return video.duration
  await new Promise<void>(resolve => {
    const finish = () => { clearTimeout(timeout); video.removeEventListener('durationchange', check); resolve() }
    const check = () => { if (Number.isFinite(video.duration)) finish() }
    const timeout = setTimeout(finish, 15_000)
    video.addEventListener('durationchange', check)
    video.currentTime = Number.MAX_SAFE_INTEGER
  })
  const duration = video.duration
  if (Number.isFinite(duration)) await seekVideo(video, 0)
  return duration
}

export async function seekVideo(video: HTMLVideoElement, time: number): Promise<void> {
  if (Math.abs(video.currentTime - time) < 0.0001 && video.readyState >= 2) return
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => { cleanup(); reject(new Error('Seeking this video took too long.')) }, 15000)
    const done = () => { cleanup(); resolve() }
    const failed = () => { cleanup(); reject(new Error('Could not seek this video.')) }
    const cleanup = () => { clearTimeout(timeout); video.removeEventListener('seeked', done); video.removeEventListener('error', failed) }
    video.addEventListener('seeked', done, { once: true })
    video.addEventListener('error', failed, { once: true })
    video.currentTime = time
  })
}

export function drawVideoFrame(video: HTMLVideoElement, canvas: HTMLCanvasElement, plan: VideoPlan) {
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas rendering is unavailable in this browser.')
  context.save()
  context.clearRect(0, 0, plan.width, plan.height)
  context.translate(plan.width / 2, plan.height / 2)
  context.scale(plan.flipX ? -1 : 1, plan.flipY ? -1 : 1)
  context.rotate(plan.rotation * Math.PI / 180)
  const w = plan.rotation % 180 ? plan.height : plan.width
  const h = plan.rotation % 180 ? plan.width : plan.height
  context.drawImage(video, plan.sourceX, plan.sourceY, plan.sourceWidth, plan.sourceHeight, -w / 2, -h / 2, w, h)
  context.restore()
}

/** The first MP4 recording in a browser stalls for about a second while its encoder starts, so let that happen in a throwaway one. */
async function warmUp(canvas: HTMLCanvasElement, mimeType: string, videoBitsPerSecond: number) {
  const stream = canvas.captureStream(30), context = canvas.getContext('2d')
  let frame = 0
  const timer = setInterval(() => { if (context) { context.fillStyle = frame++ % 2 ? '#000' : '#fff'; context.fillRect(0, 0, canvas.width, canvas.height) } }, 33)
  try {
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond })
    recorder.start(100)
    await new Promise(resolve => setTimeout(resolve, 1600))
    if (recorder.state !== 'inactive') recorder.stop()
  } catch { /* the real recording reports any problem */ } finally {
    clearInterval(timer)
    stream.getTracks().forEach(track => track.stop())
  }
}

/** Browser encoders run in real time; audio is kept unless the user selects mute. */
export async function recordVideo(video: HTMLVideoElement, plan: VideoPlan, signal: AbortSignal, progress: (fraction: number) => void): Promise<{ blob: Blob; freezeMs?: number }> {
  if (typeof MediaRecorder === 'undefined') throw new Error('Video encoding is not supported by this browser.')
  const candidates = plan.format === 'mp4' ? ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4'] : ['video/webm;codecs=vp8,opus', 'video/webm']
  const mimeType = candidates.find(type => MediaRecorder.isTypeSupported(type))
  if (!mimeType) throw new Error(`This browser cannot export ${plan.format.toUpperCase()}. Try another format or browser.`)
  const canvas = document.createElement('canvas')
  canvas.width = plan.width; canvas.height = plan.height
  if (!canvas.captureStream) throw new Error('Video recording from canvas is not supported by this browser.')
  if (plan.format === 'mp4') await warmUp(canvas, mimeType, plan.bitrate)
  await seekVideo(video, plan.start)
  if (signal.aborted) throw new Error('Video processing was cancelled.')
  drawVideoFrame(video, canvas, plan)
  const stream = canvas.captureStream(30)
  let audio: AudioContext | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  try {
    if (!plan.mute) {
      audio = new AudioContext()
      const source = audio.createMediaElementSource(video)
      const destination = audio.createMediaStreamDestination()
      source.connect(destination)
      destination.stream.getAudioTracks().forEach(track => stream.addTrack(track))
      await audio.resume()
    }
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: plan.bitrate, ...(plan.audioBitrate ? { audioBitsPerSecond: plan.audioBitrate } : {}) })
    const chunks: BlobPart[] = []
    recorder.addEventListener('dataavailable', event => { if (event.data.size) chunks.push(event.data) })
    video.playbackRate = plan.speed
    try { await video.play() } catch { throw new Error('The browser could not play this video for processing.') }
    if (signal.aborted) throw new Error('Video processing was cancelled.')
    // play() resolves before the first frame after a seek is ready. Recording from that moment would freeze
    // the opening and cut the ending off, so wait until the picture is really moving.
    const waitUntil = performance.now() + 10_000
    while (video.currentTime <= plan.start + 0.001 && !video.ended) {
      if (signal.aborted) throw new Error('Video processing was cancelled.')
      if (performance.now() > waitUntil) throw new Error('The browser could not play this video for processing.')
      await new Promise(resolve => setTimeout(resolve, 4))
    }
    drawVideoFrame(video, canvas, plan)
    let recordedAt = 0
    const result = new Promise<{ blob: Blob; durationMs: number }>((resolve, reject) => {
      let error: Error | undefined
      const timeout = setTimeout(() => finish(new Error('Video processing timed out.')), Math.max(30000, (plan.end - plan.start) / plan.speed * 1000 + 20000))
      // MediaRecorder writes in wall-clock time. Stop even if a background tab delays drawing timers.
      // If playback itself stalled, keep going until the requested end is reached.
      let deadline: ReturnType<typeof setTimeout>
      const checkEnd = () => {
        const remaining = (plan.end - video.currentTime) / plan.speed * 1000
        if (remaining <= 5 || video.ended) finish()
        else deadline = setTimeout(checkEnd, remaining)
      }
      const finish = (err?: Error) => {
        if (err) error = err
        if (recorder.state !== 'inactive') recorder.stop()
      }
      const abort = () => finish(new Error('Video processing was cancelled.'))
      const ended = () => finish()
      const update = () => { if (video.currentTime >= plan.end) finish() }
      signal.addEventListener('abort', abort, { once: true })
      video.addEventListener('ended', ended, { once: true })
      video.addEventListener('timeupdate', update)
      recorder.addEventListener('error', () => finish(new Error('The browser could not encode the video.')))
      recorder.addEventListener('stop', () => {
        clearTimeout(timeout); clearTimeout(deadline); signal.removeEventListener('abort', abort)
        video.removeEventListener('ended', ended); video.removeEventListener('timeupdate', update)
        if (timer) clearInterval(timer)
        if (error) reject(error)
        else if (!chunks.length) reject(new Error('The browser produced an empty video.'))
        else resolve({ blob: new Blob(chunks, { type: mimeType.split(';')[0] }), durationMs: performance.now() - recordedAt })
      }, { once: true })
      recordedAt = performance.now()
      recorder.start(250)
      checkEnd()
      timer = setInterval(() => {
        if (signal.aborted) return
        try {
          drawVideoFrame(video, canvas, plan)
          progress(Math.min(1, Math.max(0, (video.currentTime - plan.start) / (plan.end - plan.start))))
          if (video.ended || video.currentTime >= plan.end) finish()
        } catch (cause) { finish(cause instanceof Error ? cause : new Error('Could not render a video frame.')) }
      }, 1000 / 30)
    })
    const { blob, durationMs } = await result
    const recorded = new Uint8Array(await blob.arrayBuffer())
    const freezeMs = blob.type === 'video/webm' ? longestFreeze(recorded, durationMs) : longestMp4Freeze(recorded)
    return { blob: await addWebmDuration(blob, durationMs), freezeMs }
  } finally {
    if (timer) clearInterval(timer)
    video.pause()
    stream.getTracks().forEach(track => track.stop())
    if (audio) await audio.close().catch(() => undefined)
    canvas.width = 0; canvas.height = 0
  }
}
