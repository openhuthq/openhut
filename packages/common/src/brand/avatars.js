// Orbit Pals. Animated pose blending, glances and blinks adapted from the
// original editor, inspired by Dominik Scholz's Open Bot Avatar (MIT).
const TAU = Math.PI * 2
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))
const mix = (a, b, k) => a + (b - a) * k
const smooth = (u) => {
  const x = clamp(u)
  return x * x * (3 - 2 * x)
}

const COLORS = [
  ['Pearl', '#e8e5f8', '#b2abd9'],
  ['Peach', '#ff914b', '#ed5c3b'],
  ['Honey', '#ffc436', '#fd8b31'],
  ['Lime', '#b2e94d', '#56ce85'],
  ['Lagoon', '#36dfc4', '#15acaa'],
  ['Sky', '#52caff', '#4489f7'],
  ['Blueberry', '#6285ff', '#5452dc'],
  ['Lilac', '#b18aff', '#795de9'],
  ['Mint', '#87f0bd', '#3aca9a'],
  ['Orchid', '#ec71e4', '#c046d0'],
  ['Rose', '#ff82b4', '#ec478f'],
  ['Coral', '#ff635e', '#db3b56'],
].map(([name, value, accent]) => ({ name, value, accent }))
const HEADS = [
  ['mimo', 7, 525],
  ['kiko', 4, 665],
  ['pip', 2, 745],
  ['rolo', 10, 440],
  ['bloop', 5, 392],
  ['fig', 3, 622],
  ['tutti', 11, 825],
  ['nori', 0, 715],
  ['sagu', 8, 370],
  ['dune', 1, 320],
  ['vesper', 6, 470],
  ['pogo', 9, 590],
].map(([id, index, hz]) => ({
  id,
  name: id[0].toUpperCase() + id.slice(1),
  color: COLORS[index].value,
  hz,
}))

const REST = {
  lift: 0,
  roll: 0,
  sx: 1,
  sy: 1,
  gx: 0,
  gy: 0,
  shut: 0,
  bend: 0,
  tall: 1,
  squint: 0,
  speed: 1,
  activity: 0,
  sparkle: 0,
  dots: 0,
  burst: 0,
  zzz: 0,
  ask: 0,
  heed: 1, // heed: how much it minds the pointer
}

const noise = (seed, n) => {
  let h = (seed ^ Math.imul(n | 0, 0x9e3779b1)) >>> 0
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

function blinkAt(seed, t) {
  const slot = Math.floor(t / 4.2)
  let shut = 0
  for (const s of [slot - 1, slot]) {
    const start = s * 4.2 + 0.5 + noise(seed, s * 2) * 2.9
    for (const b of noise(seed, s * 2 + 1) > 0.8 ? [start, start + 0.34] : [start]) {
      const u = (t - b) / 0.2
      if (u > 0 && u < 1) shut = Math.max(shut, Math.sin(Math.PI * u))
    }
  }
  return shut * 0.5
}

// Eyes hold, then jump to the next thing.
function glance(t, every, at) {
  const s = Math.floor(t / every),
    a = at(s - 1),
    b = at(s),
    e = smooth((t - s * every) / 0.15)
  return [mix(a[0], b[0], e), mix(a[1], b[1], e)]
}

// A close-up for the chat status line. Read across, glance up, then
// settle back into the next pass. Keep this out of the public pose picker.
const ACTIVITY = {
  id: 'activity',
  pose({ age, seed, t, wave }) {
    const phase = age % 3.6
    const up = smooth((phase - 2.12) / 0.28) * smooth((3.3 - phase) / 0.32)
    const scan = glance(age, 0.6, (i) => [i % 2 ? 0.82 : -0.68, 0.48])
    const bounce = wave(1.12)
    return {
      activity: 1,
      gx: mix(scan[0], 0.85, up),
      gy: mix(scan[1], -0.95, up),
      roll: 4 * wave(2.24) - 7 * up,
      lift: 2.8 * bounce + 5 * up,
      sx: 1 - 0.025 * bounce,
      sy: 1 + 0.04 * bounce,
      squint: 0.18 - 0.32 * up,
      shut: blinkAt(seed, t),
      speed: 1.1,
      sparkle: smooth((phase - 2.32) / 0.22) * smooth((3.14 - phase) / 0.36),
      heed: 0,
    }
  },
}

const STATES = [
  {
    id: 'idle',
    name: 'Idle',
    hint: 'Breathes, blinks and looks around',
    pose({ t, seed, wave }) {
      const [gx, gy] = glance(t, 1.9, (k) =>
        noise(seed, 1000 + k * 3) < 0.4 ? [0, 0] : [noise(seed, 1001 + k * 3) * 1.4 - 0.7, noise(seed, 1002 + k * 3) * 0.8 - 0.4],
      )
      return {
        gx,
        gy,
        shut: blinkAt(seed, t),
        roll: 1.5 * wave(5.3, 2),
        lift: 0.5 + 0.5 * wave(3.4, 1),
        sy: 1 + 0.014 * wave(3.4),
        sx: 1 - 0.009 * wave(3.4),
      }
    },
  },
  {
    id: 'thinking',
    name: 'Thinking',
    hint: 'Looks up while a thought bubbles',
    pose({ t, seed, wave }) {
      return {
        gx: 0.55 + 0.35 * wave(4.6),
        gy: -0.9,
        roll: -5 + 1.5 * wave(4.1),
        lift: 0.6 + 0.6 * wave(5.2),
        squint: 0.12,
        shut: blinkAt(seed, t * 0.7),
        speed: 0.8,
        dots: 1,
        heed: 0.25,
      }
    },
  },
  {
    id: 'working',
    name: 'Working',
    hint: 'Looks down and scans from side to side',
    pose({ t, seed, wave }) {
      const [gx, gy] = glance(t, 0.62, (k) => [noise(seed, 2001 + k * 3) * 1.8 - 0.9, 0.25 + noise(seed, 2002 + k * 3) * 0.6]),
        beat = wave(0.7)
      return {
        gx,
        gy,
        roll: 2.5 + 0.8 * beat,
        lift: 0.5 + 0.7 * beat,
        sy: 0.985 - 0.012 * beat,
        sx: 1.008 + 0.008 * beat,
        squint: 0.3,
        shut: blinkAt(seed, t * 1.3),
        speed: 1.75,
        heed: 0.25,
      }
    },
  },
  {
    id: 'waiting',
    name: 'Waiting',
    hint: 'Needs your answer: looks at you and hops',
    pose({ t, seed, wave }) {
      const p = (t % 2.8) / 2.8,
        hop = p < 0.22 ? Math.abs(Math.sin((p / 0.22) * TAU)) * (p < 0.11 ? 1 : 0.55) : 0,
        land = p > 0.22 && p < 0.3 ? Math.sin(((p - 0.22) / 0.08) * Math.PI) : 0
      return {
        gy: -0.15,
        roll: 7 + 1.5 * wave(2.8),
        lift: 7 * hop,
        sy: 1 + 0.03 * hop - 0.05 * land,
        sx: 1 - 0.02 * hop + 0.04 * land,
        tall: 1.1,
        shut: blinkAt(seed, t),
        ask: 1,
      }
    },
  },
  {
    id: 'done',
    name: 'Done',
    hint: 'Jumps and shows happy eyes',
    pose({ age, wave }) {
      const s = age % 4.6,
        up = s < 1.5 ? Math.abs(Math.sin((s / 0.75) * Math.PI)) * (s < 0.75 ? 1 : 0.6) : 0,
        squash = s > 1.5 && s < 1.75 ? Math.sin(((s - 1.5) / 0.25) * Math.PI) : 0
      return {
        roll: s < 1.5 ? 8 * Math.sin((s / 0.75) * TAU) : 1.5 * wave(5),
        lift: 13 * up + 0.5,
        sy: 1 + 0.05 * up - 0.07 * squash + 0.012 * wave(4),
        sx: 1 - 0.03 * up + 0.05 * squash - 0.008 * wave(4),
        shut: 1,
        bend: 1,
        speed: 1.4,
        burst: s < 1.9 ? 0.001 + s / 1.9 : 0,
      }
    },
  },
  {
    id: 'sleep',
    name: 'Sleep',
    hint: 'Closes its eyes and breathes slowly',
    pose({ wave }) {
      const breath = wave(5)
      return {
        roll: 7 + 0.8 * wave(10),
        sy: 0.955 + 0.028 * breath,
        sx: 1.02 - 0.014 * breath,
        shut: 1,
        bend: -0.8,
        gy: 0.3,
        speed: 0.4,
        zzz: 1,
        heed: 0,
      }
    },
  },
]

const board = (w) => Object.assign(document.createElement('canvas'), { width: w, height: w })
const OVER = 1.5 // the canvas is this much larger than the avatar, so hops and sparks are not cut
// The template catalog also reads HEADS during the static build, without a DOM.
const pointer = { x: 0, y: 0, on: false }
const paths = new Map()
const live = new Map()
let reduced, seen, pending, last = 0

function requestFrame() {
  if (!pending) pending = requestAnimationFrame(frame)
}

function frame(now) {
  pending = null
  const dt = Math.min(0.05, (now - last) / 1000)
  last = now
  for (const me of live.values()) {
    if (!me.visible) continue
    me.tick(now / 1000, dt)
    if (me.animating()) requestFrame()
  }
}

function observe() {
  if (seen) return
  reduced = matchMedia('(prefers-reduced-motion: reduce)')
  reduced.addEventListener('change', () => {
    for (const me of live.values()) me.dirty = true
    requestFrame()
  })
  addEventListener('pointermove', (e) => Object.assign(pointer, { x: e.clientX, y: e.clientY, on: e.pointerType !== 'touch' }), { passive: true })
  const forgetPointer = () => { pointer.on = false }
  document.documentElement.addEventListener('pointerleave', forgetPointer)
  addEventListener('blur', forgetPointer)
  seen = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const me = live.get(e.target)
      if (me) {
        me.visible = e.isIntersecting
        me.dirty = true
      }
    }
    requestFrame()
  }, { rootMargin: '60px' })
}

/** mount(element, { head, color, state, size, follow, still }) → { set(options), poke(), destroy() } */
function mount(host, options) {
  observe()
  // Sidebar faces respond to their whole row, including the name and empty space.
  const hoverTarget = host.closest?.('[data-avatar-hover]')
  const canvas = board(1),
    ctx = canvas.getContext('2d')
  const seed = options.still ? 0 : Math.floor(Math.random() * 1e9)
  const me = {
    visible: true,
    dirty: true,
    o: {},
    since: performance.now() / 1000,
    from: null,
    changed: -9,
    clock: noise(seed, 3) * 9,
    look: [0, 0, 0],
    turn: [0, 0],
    poked: -9,
    skip: false,
  }
  canvas.setAttribute('aria-hidden', 'true')
  host.style.position = 'relative'
  host.append(canvas)

  // Busy sidebar faces animate on their own. Only the hovered row follows the pointer.
  const staticImage = () => me.o.still || reduced.matches
  const hovered = () => pointer.on && me.state.id !== 'sleep' && hoverTarget.matches(':hover')
  const frozen = () => staticImage() || (hoverTarget && me.state.id !== 'thinking' && me.state.id !== 'working' && me.state !== ACTIVITY && !hovered())
  me.animating = () => !frozen() || (!staticImage() && me.look[2] > 0.01)
  hoverTarget?.addEventListener('pointermove', requestFrame, { passive: true })
  const poseAt = ({ state, since }, time) => {
    const still = frozen(),
      t = still ? 0.2 : time + noise(seed, 7) * 10
    const pose = {
      ...REST,
      ...state.pose({
        t,
        seed,
        age: still ? 2.6 : Math.max(0, time - since),
        wave: (period, phase = 0) => (still ? 0 : Math.sin((TAU * t) / period + phase)),
      }),
    }
    if (still)
      Object.assign(pose, {
        lift: 0,
        activity: 0,
        sparkle: 0,
        burst: 0,
        gx: state.id === 'idle' ? 0 : pose.gx,
        gy: state.id === 'idle' ? 0 : pose.gy,
        shut: Math.round(pose.shut),
      })
    return pose
  }

  me.tick = (time, dt) => {
    const { size } = me.o
    if (!me.dirty && !me.animating()) return
    if (size < 100 && !me.dirty && (me.skip = !me.skip)) return // small ones run at half rate
    me.dirty = false
    let pose = poseAt(me, time)
    const k = frozen() ? 1 : smooth((time - me.changed) / 0.42)
    if (me.from && k < 1) {
      const before = me.from.pose ?? poseAt(me.from, time)
      for (const key in pose) pose[key] = mix(before[key], pose[key], k)
    } else me.from = null
    me.shown = pose

    let target = [0, 0, 0]
    if (!staticImage() && (hoverTarget ? hovered() : me.o.follow && pointer.on)) {
      const box = host.getBoundingClientRect(),
        dx = pointer.x - (box.left + box.width / 2),
        dy = pointer.y - (box.top + box.height * 0.5),
        far = Math.hypot(dx, dy) || 1
      const reach = Math.min(1, far / (hoverTarget ? size * 0.5 : Math.max(90, size * 0.7)))
      target = [(dx / far) * reach, (dy / far) * reach, 1]
    }
    const ease = 1 - Math.exp(-dt * (hoverTarget ? 36 : 11))
    me.look = staticImage() ? target : me.look.map((v, i) => mix(v, target[i], ease))
    if (frozen() && me.look[2] <= 0.01) me.look = target
    const [x, y, attention] = me.look
    const gaze = hoverTarget ? attention : attention * pose.heed
    pose = { ...pose, gx: mix(pose.gx, x, gaze), gy: mix(pose.gy, y, gaze) }

    // The eyes go first and the head follows.
    const follow = 1 - Math.exp(-dt * (hoverTarget ? 22 : size < 100 ? 12 : 6))
    me.turn = frozen() && !attention ? [pose.gx, pose.gy] : [mix(me.turn[0], pose.gx, follow), mix(me.turn[1], pose.gy, follow)]
    if (hoverTarget) {
      pose.roll = mix(pose.roll, me.turn[0] * 9, attention)
      pose.lift += 2.5 * attention
      pose.tall = mix(pose.tall, 1.28, attention)
      pose.squint *= 1 - attention
    }

    const poke = time - me.poked
    if (poke >= 0 && poke < 0.7 && !frozen()) {
      const happy = smooth(poke / 0.09) * smooth((0.7 - poke) / 0.16)
      pose.shut = mix(pose.shut, 1, happy)
      pose.bend = mix(pose.bend, 1, happy)
      const squash = Math.exp(-6 * poke) * Math.cos(poke * 22) * 0.16
      pose.sy -= squash
      pose.sx += squash * 0.7
    }
    me.clock += dt * (size < 100 ? 2 : 1) * pose.speed * 2.6
    draw(pose, time)
  }

  function draw(p, time) {
    const { head, color, size } = me.o,
      px = canvas.width,
      unit = px / OVER / 100,
      small = size <= 40
    // Everything is in percent units, with the avatar's own box at 0..100.
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, px, px)
    ctx.setTransform(unit, 0, 0, unit, (px - 100 * unit) / 2, (px - 100 * unit) / 2)
    ctx.fillStyle = color
    effects(p, time, small)
    ctx.save()
    ctx.translate(50, 56 - p.lift - (frozen() ? 0 : 1.55 * Math.sin(me.clock)))
    ctx.rotate((p.roll * Math.PI) / 180)
    ctx.scale(p.sx, p.sy)
    ctx.translate(-50, -56)
    body(p, head, small, time)
    ctx.restore()
  }

  // Each silhouette lives in a 100 × 100 box.
  // The face and moving parts share anchors so the eyes stay in the body.
  function body(p, { id }, small, time) {
    const t = frozen() ? 0 : me.clock
    const wave = Math.sin(t),
      beat = Math.sin(t * 1.7)
    const [tx, ty] = me.turn
    const perk = p.burst ? Math.sin(p.burst * Math.PI) : 0
    const jiggle = frozen() ? 0 : Math.max(0, 1 - (performance.now() / 1000 - me.poked) * 1.6)
    // Each character works with its own moving parts, even at chat size.
    const busy = p.activity
    const wiggle = 5 * wave + 9 * perk + 14 * jiggle
    // Clip a single shade to each moving part. A negative depth gives inset ears a shaded upper lip.
    const fillPart = (path, depth) => {
      ctx.fill(path)
      if (!depth) return
      ctx.save()
      ctx.clip(path)
      ctx.translate(-0.45 * depth, -depth)
      const outside = new Path2D(path)
      outside.rect(-50, -50, 200, 200)
      ctx.fillStyle = 'rgb(37 16 74 / 14%)'
      ctx.fill(outside, 'evenodd')
      ctx.restore()
    }
    const shape = (d, depth = 4.5) => {
      if (!paths.has(d)) paths.set(d, new Path2D(d))
      fillPart(paths.get(d), depth)
    }
    const oval = (x, y, rx, ry, angle = 0, depth = 0) => {
      const path = new Path2D()
      path.ellipse(x, y, rx, ry, angle, 0, TAU)
      fillPart(path, depth)
    }
    const pivot = (x, y, a, draw) => {
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate((a * Math.PI) / 180)
      ctx.translate(-x, -y)
      draw()
      ctx.restore()
    }
    function pair(draw) {
      for (const s of [-1, 1]) {
        ctx.save()
        if (s === 1) {
          ctx.translate(100, 0)
          ctx.scale(-1, 1)
        }
        draw(s)
        ctx.restore()
      }
    }
    const eyes = (x, y, gap = 10, r = 3.95) => {
      const attention = hoverTarget ? me.look[2] : 0
      x += tx * r * 1.36 + (p.gx - tx) * 2 + p.gx * r * attention
      y += ty * 3 + (p.gy - ty) * 1.6 + p.gy * 4 * attention
      ctx.save()
      if (attention) {
        // Keep the eyes level as the body leans toward the pointer.
        ctx.translate(x, y)
        ctx.rotate((-p.roll * attention * Math.PI) / 180)
        ctx.translate(-x, -y)
      }
      ctx.fillStyle = ctx.strokeStyle = '#171421'
      ctx.lineCap = 'round'
      for (const s of [-1, 1]) {
        const turn = 1 - 0.16 * Math.max(0, s * tx)
        const ex = x + s * gap * turn
        const w = r * (small ? 1.24 : 1) * turn
        const h = w * p.tall * (1 - p.squint)
        const closed = clamp(2 * p.shut),
          curl = clamp(2 * p.shut - 1)
        if (closed >= 0.8) {
          const bend = w * p.bend * curl
          ctx.lineWidth = w * 0.76
          ctx.lineJoin = 'round'
          ctx.beginPath()
          ctx.moveTo(ex - w, y + bend * 0.55)
          if (bend > 0) {
            ctx.lineTo(ex, y - bend * 0.66)
            ctx.lineTo(ex + w, y + bend * 0.55)
          } else {
            ctx.quadraticCurveTo(ex, y - bend * 1.42, ex + w, y + bend * 0.55)
          }
          ctx.stroke()
        } else {
          ctx.save()
          ctx.translate(ex, y)
          ctx.scale(1, 1 - closed)
          oval(0, 0, w * 1.32, h * 1.35)
          ctx.fillStyle = '#fff'
          dot(-w * 0.34, -h * 0.38, w * (small ? 0.48 : 0.41))
          ctx.restore()
        }
      }
      ctx.restore()
    }
    switch (id) {
      case 'mimo':
        pair((s) =>
          pivot(38, 38, wiggle + busy * (12 * wave + s * 9 * beat) - s * tx * 8 + beat * s * 3 - p.zzz * 18, () => {
            ctx.lineWidth = 5.6
            ctx.strokeStyle = ctx.fillStyle
            ctx.beginPath()
            ctx.moveTo(39, 37)
            ctx.quadraticCurveTo(38, 23, 26, 15)
            ctx.stroke()
            ctx.fillStyle = me.accent
            oval(25, 14, 7.7, 7.7, 0, 1.9)
          }),
        )
        shape(
          'M 11 66 C 11 44 27 27 50 27 C 73 27 89 44 89 66 C 89 81 82 92 71 92 C 59 92 60 82 50 82 C 40 82 41 92 29 92 C 18 92 11 81 11 66Z',
        )
        eyes(50, 56, 10.5)
        break
      case 'kiko':
        pair((s) =>
          pivot(27, 51, wiggle + busy * 13 * beat + s * tx * 4, () => {
            ctx.fillStyle = me.accent
            pivot(25, 44, beat * 5 - 8 * p.zzz, () => oval(18, 38, 8, 16, -0.78))
            oval(16, 50, 15, 8.5)
            pivot(25, 56, -beat * 5 + 8 * p.zzz, () => oval(18, 62, 8, 16, 0.78))
          }),
        )
        oval(50, 50, 33, 28, 0, 4.5)
        eyes(50, 49, 11)
        break
      case 'pip':
        pair((s) =>
          pivot(38, 41, wiggle + busy * 23 * Math.max(0, s * wave) ** 3 + s * beat * 4 - s * 7 - p.zzz * 12, () => {
            shape('M47 41 C43 17 24 3 12 15 C1 26 7 52 17 52 C26 52 24 36 34 47Z', 2.5)
            ctx.fillStyle = me.accent
            shape('M32 31 C23 16 12 22 12 36 C12 47 18 49 21 41 Q25 30 32 31Z', -2)
          }),
        )
        shape('M19 60 C19 42 30 29 50 29 C70 29 81 42 81 60 C81 79 70 88 50 88 C30 88 19 79 19 60Z')
        eyes(50, 59, 9.8)
        break
      case 'rolo':
        pivot(50, 53, -17 + (3 + 11 * busy) * wave, () => {
          ctx.lineWidth = 6
          ctx.strokeStyle = '#b5b4bb'
          ctx.beginPath()
          ctx.ellipse(50, 56, 45, 13, 0, Math.PI, TAU)
          ctx.stroke()
          const orbit = t * 0.56
          const moon = () => {
            ctx.fillStyle = me.accent
            oval(50 + 45 * Math.cos(orbit), 56 + 13 * Math.sin(orbit), 6 * busy, 6 * busy)
            ctx.fillStyle = me.o.color
          }
          if (busy && Math.sin(orbit) < 0) moon()
          oval(50, 53, 30, 30, 0, 5)
          ctx.beginPath()
          ctx.ellipse(50, 56, 45, 13, 0, 0, Math.PI)
          ctx.stroke()
          if (busy && Math.sin(orbit) >= 0) moon()
        })
        eyes(50, 49, 9.5)
        break
      case 'bloop':
        for (let i = 0; i < 4; i++) {
          const x = 24.5 + i * 17
          const a = frozen() ? 0 : Math.sin(t + i * 1.5)
          pivot(x, 56, (8 + 16 * busy) * a, () => {
            ctx.fillStyle = me.accent
            oval(x, 63, 8, 19 + (i === 1 || i === 2 ? 6 : 0) + a * (3 + 4 * busy))
          })
        }
        shape(
          'M16 55 C16 29 30 13 50 13 C70 13 84 29 84 55 C84 66 71 68 67 60 C64 69 54 69 50 61 C46 69 36 69 33 60 C29 68 16 66 16 55Z',
        )
        eyes(50, 45, 10.5)
        break
      case 'fig':
        pivot(50, 39, wiggle + tx * 10 + busy * 19 * wave, () => {
          ctx.fillStyle = me.accent
          shape('M50 41 C22 40 11 7 28 11 C44 14 48 21 50 31 C54 8 82 2 79 14 C76 30 64 40 50 41Z', 2.8)
        })
        shape('M16 65 C16 51 37 31 50 31 C63 31 84 51 84 65 C84 82 70 89 50 89 C30 89 16 82 16 65Z')
        eyes(50, 63, 9.5)
        break
      case 'tutti':
        pair((s) =>
          pivot(29, 59, wiggle + beat * s * (9 + 16 * busy) - p.zzz * 20, () => {
            shape('M37 69 Q10 67 12 40 L22 38 Q21 52 37 51Z', 2)
            ctx.fillStyle = me.accent
            shape('M16 49 C3 47 0 30 6 22 Q8 19 11 23 L18 32 L24 23 Q27 19 29 24 C35 36 29 51 16 49Z', 3.2)
          }),
        )
        pair((s) => pivot(36, 68, s * beat * 9, () => oval(35, 72, 7, 11, 0.32)))
        oval(50, 55, 28, 22, 0, 4)
        eyes(50, 52, 9.5, 3.55)
        break
      case 'nori':
        pivot(50, 50, wiggle + busy * 12 * t, () => {
          for (let i = 0; i < 7; i++) pivot(50, 50, (360 * i) / 7, () => oval(50, 30, 16, 22))
          ctx.fillStyle = me.accent
          const radius = 24 + beat * 0.6
          oval(50, 50, radius, radius, 0, 3.5)
        })
        eyes(50, 49, 9.6)
        break
      case 'sagu':
        pair((s) =>
          pivot(34, 56, wiggle + s * (beat * 4 + busy * 21 * wave), () => {
            ctx.strokeStyle = ctx.fillStyle
            ctx.lineJoin = ctx.lineCap = 'round'
            ctx.lineWidth = 16
            const y = s < 0 ? 62 : 53
            ctx.beginPath()
            ctx.moveTo(37, y)
            ctx.quadraticCurveTo(14, y, 14, y - 17)
            ctx.lineTo(14, y - 25)
            ctx.stroke()
          }),
        )
        shape('M29 34 C29 5 71 5 71 34 L69 72 Q69 89 50 89 Q31 89 31 72Z')
        pivot(61, 21, 25 + wiggle, () => {
          ctx.fillStyle = me.accent
          for (const angle of [-58, 0, 58]) {
            pivot(61, 21, angle, () => oval(61, 15, 4, 8))
          }
        })
        eyes(50, 42, 8.45, 3.35)
        break
      case 'dune':
        pair((s) =>
          pivot(30, 40, wiggle + tx * s * 7 - p.zzz * 12, () => {
            ctx.fillStyle = me.accent
            shape('M40 38 C28 55 3 37 14 14 Q17 8 20 15 C24 26 38 21 40 38Z', 2.8)
          }),
        )
        for (let i = 0; i < 4; i++) oval(23 + 18 * i, 71, 8.5, 12 + Math.sin(t + i * Math.PI) * (2 + 5 * busy))
        shape('M12 59 Q12 28 42 28 H58 Q88 28 88 59 Q88 74 72 74 H28 Q12 74 12 59Z')
        pair(() => {
          ctx.fillStyle = me.accent
          shape('M42 28 H48 V35 A3 3 0 0 1 42 35Z', 0)
        })
        eyes(50, 51, 11)
        break
      case 'vesper':
        pair((s) =>
          pivot(32, 50, wiggle + beat * 4 + s * tx * 6 + busy * (s * wave * 10 - 9) - p.zzz * 21, () => {
            shape('M42 40 C31 32 18 10 10 12 C1 15 4 59 33 66Z', 3)
            ctx.fillStyle = me.earColor
            shape('M36 46 C28 39 18 23 13 23 C9 24 15 52 30 57Z', -2.2)
          }),
        )
        shape('M24 51 C24 33 36 25 50 25 C64 25 76 33 76 51 C76 68 62 68 56 81 Q50 95 44 81 C38 68 24 68 24 51Z')
        eyes(50, 49, 9.2, 3.8)
        break
      case 'pogo':
        pivot(50, 68, beat * 9, () => oval(50, 70, 17, 20, 0, 3))
        ctx.translate(0, -busy * 9 * wave)
        shape('M7 48 C7 31 28 12 50 12 C72 12 93 31 93 48 C93 61 82 64 50 64 C18 64 7 61 7 48Z')
        eyes(50, 42, 10.5)
        break
    }
  }

  function dot(x, y, r) {
    if (r > 0) {
      ctx.beginPath()
      ctx.arc(x, y, r, 0, TAU)
      ctx.fill()
    }
  }

  function effects(p, time, small) {
    const still = frozen(),
      t = still ? 1 : time + noise(seed, 5) * 5,
      big = small ? 1.5 : 1,
      { head } = me.o
    if (p.sparkle > 0.01) {
      ctx.save()
      ctx.translate(94, 9 - 4 * p.sparkle)
      ctx.scale(p.sparkle, p.sparkle)
      ctx.fillStyle = me.accent
      ctx.beginPath()
      ctx.moveTo(0, -13)
      for (let i = 0; i < 4; i++) {
        ctx.quadraticCurveTo(1.5, -1.5, 13, 0)
        ctx.rotate(TAU / 4)
      }
      ctx.fill()
      ctx.restore()
    }
    if (p.dots > 0.01)
      for (let i = 0; i < 3; i++) {
        // a thought, rising from small to large
        const beat = still ? 1 : 0.78 + 0.22 * Math.sin(t * 4 - i * 1.1)
        dot(103 + i * 5 - 6, 27 - i * 13, (2.4 + i * 1.5) * Math.sqrt(big) * beat * p.dots)
      }
    if (p.burst > 0 && p.burst < 1)
      for (let i = 0; i < (small ? 8 : 16); i++) {
        const a = -Math.PI / 2 + (i / (small ? 7 : 15) - 0.5) * 4 + noise(seed, 30 + i) * 0.2,
          out = (40 + noise(seed, 50 + i) * 30) * (1 - (1 - p.burst) ** 3)
        dot(
          50 + Math.cos(a) * out,
          46 + Math.sin(a) * out + 18 * p.burst ** 2,
          3.8 * (1 - p.burst) ** 0.7 * big * (0.6 + noise(seed, 60 + i) * 0.7),
        )
      }
    if (p.zzz > 0.01)
      for (let i = 0; i < 2; i++) {
        const u = still ? 0.45 + i * 0.3 : (t / 3.6 + i / 2) % 1
        glyph('z', 99 + u * 8 + Math.sin(u * 6) * 2, 34 - u * 30, (11 + u * 10) * big, p.zzz * Math.sin(u * Math.PI), 0.1)
      }
    if (p.ask > 0.01)
      glyph('?', 103, 18 - p.lift * 0.6, 30 * Math.sqrt(big) * p.ask, p.ask, 0.15 + (still ? 0 : 0.12 * Math.sin(t * 2.6)))
  }

  function glyph(text, x, y, size, alpha, turn) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(turn)
    ctx.globalAlpha = clamp(alpha)
    ctx.font = `800 ${size}px ui-rounded, "SF Pro Rounded", system-ui, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, 0, 0)
    ctx.restore()
  }

  me.set = (next) => {
    const was = me.o,
      time = performance.now() / 1000
    me.o = { size: 96, follow: false, still: false, ...was, ...next }
    if (typeof me.o.head === 'string') me.o.head = HEADS.find((h) => h.id === me.o.head) ?? HEADS[0]
    me.o.color = next.color || (me.o.head === was.head && was.color) || me.o.head.color
    if (me.o.color !== was.color) {
      me.accent = COLORS.find((c) => c.value === me.o.color)?.accent ?? me.o.color
      me.earColor = me.o.color === '#e8e5f8' ? me.accent : `color-mix(in srgb, ${me.o.color} 55%, white)`
    }
    const state = me.o.state === ACTIVITY.id ? ACTIVITY : STATES.find((s) => s.id === me.o.state) ?? STATES[0]
    if (me.state && state !== me.state) {
      // Mid-change, go on from the pose on screen instead of jumping.
      me.from = me.from ? { pose: me.shown } : { state: me.state, since: me.since }
      me.changed = me.since = time
    }
    me.state = state
    const px = Math.round(me.o.size * OVER * (me.o.pixelRatio || Math.min(3, devicePixelRatio || 1)))
    if (canvas.width !== px) {
      const off = (me.o.size * (1 - OVER)) / 2
      canvas.width = canvas.height = px
      host.style.width = host.style.height = `${me.o.size}px`
      canvas.style.cssText = `position:absolute;left:${off}px;top:${off}px;width:${me.o.size * OVER}px;height:${me.o.size * OVER}px;max-width:none;pointer-events:none`
    }
    me.dirty = true
    requestFrame()
  }
  me.draw = () => {
    me.dirty = true
    me.tick(performance.now() / 1000, 0.016)
  }
  me.poke = () => {
    if (hoverTarget) return
    me.poked = performance.now() / 1000
  }
  me.destroy = () => {
    hoverTarget?.removeEventListener('pointermove', requestFrame)
    live.delete(host)
    seen.unobserve(host)
    canvas.remove()
  }
  me.set(options)
  me.draw()
  live.set(host, me)
  seen.observe(host)
  return me
}

function avatarImage({ head, color, state = 'idle', size, tile = false, padding = 1 }) {
  const host = document.createElement('span')
  const avatar = mount(host, { head, color, state, size, pixelRatio: 1, still: true })
  try {
    const source = host.firstElementChild
    const output = board(size)
    const ctx = output.getContext('2d')
    if (tile) {
      ctx.fillStyle = `color-mix(in srgb, ${avatar.o.color} 18%, white)`
      ctx.fillRect(0, 0, size, size)
    }
    const side = size * padding
    const offset = (source.width - side) / 2
    ctx.drawImage(source, offset, offset, side, side, 0, 0, size, size)
    return output.toDataURL('image/png')
  } finally {
    avatar.destroy()
  }
}

export { HEADS, STATES, COLORS, mount, avatarImage }
