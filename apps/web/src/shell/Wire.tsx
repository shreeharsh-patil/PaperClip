import { useEffect, useRef } from 'react'

/**
 * The house illustration style: every picture is one length of wire.
 * Each shape is a single unbroken path so the hero can bend one into the next.
 */
export const WIRES: Record<string, string> = {
  clip: 'M84 72V132A16 16 0 0 0 116 132V56A27 27 0 0 0 62 56V140A38 38 0 0 0 138 140V64',
  images: 'M26 148L74 92L104 126L128 102L174 148V46Q174 34 162 34H38Q26 34 26 46V154Q26 166 38 166H162Q174 166 174 154V148',
  pdf: 'M120 28V66H156L120 28H56Q46 28 46 38V162Q46 172 56 172H146Q156 172 156 162V66',
  data: 'M26 168V112H60V168V72H96V168V94H132V168V34H168V168H20',
  developer: 'M72 48L24 100L72 152L128 48L176 100L128 152',
  text: 'M28 168L100 30L172 168L144 114H56',
  design: 'M100 26L145 164L28 79H172L55 164Z',
  career: 'M82 28H118L128 52L107 70L132 142L100 174L68 142L93 70L72 52L82 28',
  files: 'M24 84V52Q24 42 34 42H78L96 62H166Q176 62 176 72V150Q176 160 166 160H34Q24 160 24 150V84H176',
  utilities: 'M80 172H120V144C120 122 156 112 156 76C156 46 130 26 100 26C70 26 44 46 44 76C44 112 80 122 80 144V172',
  business: 'M126 74H50V28H150V170L133 153L117 170L100 153L83 170L67 153L50 170V74',
  social: 'M40 38H160Q176 38 176 54V120Q176 136 160 136H98L60 170V136H40Q24 136 24 120V54Q24 38 40 38',
  security: 'M60 88V66C60 18 140 18 140 66V88H154Q164 88 164 98V160Q164 170 154 170H46Q36 170 36 160V98Q36 88 46 88H140',
  media: 'M18 100H40L53 62L68 138L84 30L100 170L116 54L132 132L146 80L158 100H182',
}

export function WireGlyph({ shape, className }: { shape: string; className?: string }) {
  const d = WIRES[shape] ?? WIRES.clip
  return (
    <svg className={`wire ${className ?? ''}`} viewBox="0 0 200 200" aria-hidden="true">
      <path className="wire-shadow" d={d} pathLength={1} />
      <path className="wire-edge" d={d} pathLength={1} />
      <path className="wire-body" d={d} pathLength={1} />
      <path className="wire-shine" d={d} pathLength={1} />
    </svg>
  )
}

const POINTS = 240
const cache = new Map<string, Float32Array>()

function sample(shape: string): Float32Array {
  const hit = cache.get(shape)
  if (hit) return hit
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('d', WIRES[shape] ?? WIRES.clip)
  const total = path.getTotalLength()
  const out = new Float32Array(POINTS * 2)
  for (let i = 0; i < POINTS; i++) {
    const p = path.getPointAtLength((total * i) / (POINTS - 1))
    out[i * 2] = p.x
    out[i * 2 + 1] = p.y
  }
  cache.set(shape, out)
  return out
}

// A stiff ease with a little overshoot: wire springs past the bend, then settles.
const bend = (t: number) => {
  const u = t - 1
  return 1 + 2.1 * u * u * u + 1.1 * u * u
}

const BEND_MS = 900
const REACH = 46

/** The hero wire. Bends between shapes and gives way under the pointer. */
export function BendingWire({ shape, still }: { shape: string; still: boolean }) {
  const svg = useRef<SVGSVGElement>(null)
  const current = useRef<Float32Array | null>(null)
  const push = useRef(new Float32Array(POINTS * 2))
  const speed = useRef(new Float32Array(POINTS * 2))
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const wake = useRef<() => void>(() => {})

  useEffect(() => {
    const el = svg.current
    if (!el || typeof el.getScreenCTM !== 'function') return
    const target = sample(shape)
    const from = current.current ?? target
    const paths = el.querySelectorAll('path')
    const base = new Float32Array(POINTS * 2)
    const started = performance.now()
    let frame = 0
    let last = started

    const draw = () => {
      let d = ''
      for (let i = 0; i < POINTS; i++) {
        d += `${i ? 'L' : 'M'}${(base[i * 2] + push.current[i * 2]).toFixed(1)} ${(base[i * 2 + 1] + push.current[i * 2 + 1]).toFixed(1)}`
      }
      paths.forEach(p => p.setAttribute('d', d))
    }

    if (still) {
      base.set(target)
      push.current.fill(0)
      speed.current.fill(0)
      current.current = base
      draw()
      wake.current = () => {}
      return
    }

    const tick = (now: number) => {
      const t = Math.min(1, (now - started) / BEND_MS)
      const step = Math.min(2, (now - last) / 16.7)
      last = now
      const e = t >= 1 ? 1 : bend(t)
      const at = pointer.current
      let moving = 0
      for (let i = 0; i < POINTS; i++) {
        const x = i * 2
        const y = x + 1
        base[x] = from[x] + (target[x] - from[x]) * e
        base[y] = from[y] + (target[y] - from[y]) * e
        let wantX = 0
        let wantY = 0
        if (at) {
          const dx = base[x] - at.x
          const dy = base[y] - at.y
          const dist = Math.hypot(dx, dy) || 1
          if (dist < REACH) {
            const force = ((REACH - dist) / REACH) ** 2 * 26
            wantX = (dx / dist) * force
            wantY = (dy / dist) * force
          }
        }
        speed.current[x] = (speed.current[x] + (wantX - push.current[x]) * 0.12 * step) * 0.8
        speed.current[y] = (speed.current[y] + (wantY - push.current[y]) * 0.12 * step) * 0.8
        push.current[x] += speed.current[x] * step
        push.current[y] += speed.current[y] * step
        moving = Math.max(moving, Math.abs(speed.current[x]), Math.abs(speed.current[y]))
      }
      current.current = base
      draw()
      frame = t < 1 || moving > 0.01 ? requestAnimationFrame(tick) : 0
    }
    frame = requestAnimationFrame(tick)
    wake.current = () => {
      if (frame) return
      last = performance.now()
      frame = requestAnimationFrame(tick)
    }
    return () => {
      cancelAnimationFrame(frame)
      current.current = Float32Array.from(base)
    }
  }, [shape, still])

  const d = WIRES[shape] ?? WIRES.clip
  // React only writes the first path; the effect owns `d` afterwards.
  const first = useRef(d)
  return (
    <svg
      ref={svg}
      className="wire hero-wire"
      viewBox="0 0 200 200"
      aria-hidden="true"
      onPointerMove={e => {
        const m = e.currentTarget.getScreenCTM()
        if (!m) return
        pointer.current = { x: (e.clientX - m.e) / m.a, y: (e.clientY - m.f) / m.d }
        wake.current()
      }}
      onPointerLeave={() => { pointer.current = null; wake.current() }}
    >
      <path className="wire-shadow" d={first.current} />
      <path className="wire-edge" d={first.current} />
      <path className="wire-body" d={first.current} />
      <path className="wire-shine" d={first.current} />
    </svg>
  )
}
