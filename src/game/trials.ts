import {
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  TorusGeometry,
  type Object3D,
} from 'three'
import { TICK_DT } from '../net/types'
import { Run, courses, encode, maxFrames, replay } from './circuit'
import { boostEngaged, type FlightCmd, type FlightState } from './flight'
import { Rider } from './world/rider'

const time = (ms: number) => (ms / 1000).toFixed(3) + ' s'
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.querySelector<T>('#' + id)!
const modal = el<HTMLDialogElement>('trials')
const selector = el<HTMLSelectElement>('course')
const ghost = el<HTMLSelectElement>('ghost')
const hud = el('race-hud')
const publish = el<HTMLFormElement>('publish')
const note = el('race-note')
const clock = hud.querySelector('strong')!
const cue = hud.querySelector('small')!
type Ghost = ReturnType<typeof replay>
type Board = { leaders: { name: string; time: number }[]; tape?: number[][] }

// Blend only the presentation. Every recorded crossing uses unmodified fixed-step physics.
function blend(a: FlightState, b: FlightState, t: number) {
  const out = { ...b }
  for (const axis of ['x', 'y', 'z', 'yaw', 'pitch', 'roll'] as const) out[axis] = a[axis] + (b[axis] - a[axis]) * t
  return out
}

function makeGates() {
  const ring = new TorusGeometry(1, 0.027, 10, 96)
  const trim = new TorusGeometry(1.058, 0.006, 6, 96)
  const gold = new MeshStandardMaterial({ color: 0xffbf50, metalness: 0.74, roughness: 0.24, emissive: 0x833909 })
  const light = new MeshBasicMaterial({ color: 0xffed9d })
  const gem = new OctahedronGeometry(0.075)
  return [0, 1].map((i) => {
    const group = new Group()
    const mat = i
      ? new MeshBasicMaterial({ color: 0xffcf7d, transparent: true, opacity: 0.45, depthWrite: false })
      : gold
    group.add(new Mesh(ring, mat))
    if (!i) {
      group.add(new Mesh(trim, light))
      for (let j = 0; j < 8; j++) {
        const jewel = new Mesh(gem, light)
        jewel.rotation.z = (j * Math.PI) / 4
        jewel.position.set(-Math.sin(jewel.rotation.z), Math.cos(jewel.rotation.z), 0).multiplyScalar(1.04)
        jewel.scale.y = 2
        group.add(jewel)
      }
    }
    return group
  })
}

export class Trials {
  get active() {
    return !hud.hidden
  }
  run: Run | null = null
  boosting = false
  private course = courses[0]
  private local: Ghost = null
  private leader: Ghost = null
  private rival: Ghost = null
  private request = 0
  private previous?: FlightState
  private started = 0
  private split = ''
  private gates = makeGates()
  private shade = new Group()
  private tint = new MeshBasicMaterial({ color: 0x75edff, transparent: true, depthWrite: false })
  private change: (active: boolean) => void
  private sound: (finish: boolean) => void
  constructor(scene: Object3D, broom: Object3D, change: (active: boolean) => void, sound: (finish: boolean) => void) {
    this.change = change
    this.sound = sound
    const mount = broom.clone()
    mount.getObjectByName('first-person')?.removeFromParent()
    this.shade.add(mount, new Rider())
    this.shade.traverse((m) => {
      if (m instanceof Mesh) {
        m.material = this.tint
        m.castShadow = false
      }
    })
    for (const obj of [...this.gates, this.shade]) {
      obj.visible = false
      scene.add(obj)
    }
    for (const c of courses) selector.add(new Option(c.name, c.id))
    selector.onchange = () => {
      this.course = courses[selector.selectedIndex]
      this.menu()
    }
    el('race-start').onclick = el('race-retry').onclick = () => this.start()
    el('race-back').onclick = () => modal.close()
    el('race-exit').onclick = () => this.menu()
    publish.onsubmit = (e) => {
      e.preventDefault()
      if (this.run?.finished) void this.board(this.run)
    }
    window.addEventListener('keydown', (e) => {
      if (!this.run || modal.open || e.repeat) return
      if (e.code === 'KeyB') this.start()
      if (e.code === 'Escape') this.menu()
    })
    modal.onclose = () => {
      if (hud.hidden) this.run = null
    }
  }
  private get key() {
    return 'fenice.trial.v1.' + this.course.id
  }
  async board(run?: Run) {
    const seq = ++this.request
    const name = publish.querySelector('input')!.value
    const submit = publish.querySelector('button')!
    submit.disabled = !!run
    const rows = el('leaders')
    try {
      const res = await fetch(
        '/api/trials/' + this.course.id,
        run
          ? {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ name, tape: run.tape }),
            }
          : {},
      )
      if (!res.ok) throw Error()
      const data: Board = await res.json()
      if (seq !== this.request) return
      this.leader = replay(this.course, data.tape)
      ghost.options[1].disabled = !this.leader
      rows.replaceChildren()
      for (const item of data.leaders) {
        const li = document.createElement('li')
        const score = document.createElement('b')
        score.textContent = time(item.time)
        li.append(item.name, score)
        rows.append(li)
      }
      if (!rows.children.length) rows.textContent = 'Set the first time'
      if (run) {
        publish.hidden = true
        note.textContent = data.leaders.some((i) => i.time === run.time && i.name === name)
          ? 'Run published'
          : 'Verified · Outside the top ten'
      }
    } catch {
      if (seq !== this.request) return
      rows.textContent = run ? 'Unable to share. Try again.' : 'Offline · Local times available'
    } finally {
      if (seq === this.request) submit.disabled = false
    }
  }
  menu(result?: Run) {
    document.exitPointerLock?.()
    if (!hud.hidden) this.change(false)
    this.run = result ?? null
    hud.hidden = true
    document.body.classList.remove('racing')
    document.body.classList.add('room-open')
    for (const obj of [...this.gates, this.shade]) obj.visible = false
    this.local = this.leader = null
    try {
      this.local = replay(this.course, JSON.parse(localStorage.getItem(this.key) ?? 'null'))
    } catch {}
    let message =
      this.course === courses[0] ? 'Stay low · Hold boost for speed' : 'Climb and weave · Aim through the gold'
    if (result) {
      message = 'Time expired'
      if (result.finished) {
        message = time(result.time)
        if (!this.local || result.time < this.local.time) {
          try {
            localStorage.setItem(this.key, JSON.stringify(result.tape))
            this.local = replay(this.course, result.tape)
            message += ' · Personal best'
          } catch {
            message += ' · Storage unavailable'
          }
        }
      }
    }
    el('race-result').textContent = message
    el('race-best').textContent =
      (this.local ? 'Best ' + time(this.local.time) + ' · ' : '') +
      this.course.gates.length +
      ' gates in order · 90 s limit'
    publish.hidden = !result?.finished
    note.textContent = publish.hidden ? '' : 'Sharing makes your alias and flight replay public.'
    ghost.options[1].disabled = true
    if (ghost.value === 'leader') ghost.value = 'local'
    el('leaders').textContent = 'Loading…'
    if (!modal.open) modal.showModal()
    modal.scrollTop = 0
    void this.board()
  }
  private start() {
    ++this.request
    this.rival = ghost.value === 'leader' ? this.leader : ghost.value === 'local' ? this.local : null
    this.run = new Run(this.course)
    this.previous = { ...this.run.state }
    this.split = ''
    this.boosting = false
    this.started = performance.now() + 3000
    modal.close()
    hud.hidden = false
    document.body.classList.add('racing')
    document.body.classList.remove('room-open')
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    this.change(true)
  }
  tick(now: number, input: (speed: number, countdown?: boolean) => FlightCmd) {
    const run = this.run!
    const elapsed = (now - this.started) / 1000
    if (elapsed < 0) input(run.state.speed, true)
    while (run.tape.length < Math.floor(elapsed / TICK_DT)) {
      const cmd = input(run.state.speed)
      this.boosting = boostEngaged(cmd, run.state.boost)
      const index = run.splits.length
      Object.assign(this.previous!, run.state)
      run.step(encode(cmd))
      if (run.splits.length > index) {
        this.sound(run.finished)
        const delta = this.rival ? run.splits[index] - this.rival.splits[index] : 0
        this.split = this.rival ? (delta > 0 ? '+' : '') + time(delta) : time(run.splits[index])
      }
      if (run.finished || run.tape.length >= maxFrames) {
        this.menu(run)
        return null
      }
    }
    const index = run.splits.length
    this.gates.forEach((ring, i) => {
      const gate = this.course.gates[index + i]
      ring.visible = !!gate
      if (gate) {
        ring.position.set(...gate)
        ring.scale.setScalar(this.course.radius)
      }
    })
    const { x, y, z, yaw } = run.state
    const [gx, gy, gz] = this.course.gates[index]
    const angle = Math.atan2(gx - x, z - gz) - yaw
    const dir =
      Math.cos(angle) < 0
        ? 'Turn back'
        : Math.abs(Math.sin(angle)) > 0.25
          ? Math.sin(angle) > 0
            ? 'Right'
            : 'Left'
          : Math.abs(gy - y) > 5
            ? gy > y
              ? 'Climb'
              : 'Dive'
            : ''
    clock.textContent = elapsed < 0 ? 'Ready · ' + Math.ceil(-elapsed) : time(run.time)
    cue.textContent = [
      'Gate ' + (index + 1) + '/' + this.course.gates.length,
      dir,
      Math.round(Math.hypot(gx - x, gy - y, gz - z)) + ' m',
      this.split,
    ]
      .filter(Boolean)
      .join(' · ')
    const fraction = Math.max(0, elapsed / TICK_DT - run.tape.length)
    const target = this.rival?.poses[run.tape.length]
    const pose = target && blend(this.rival?.poses[run.tape.length - 1] ?? target, target, fraction)
    this.shade.visible = !!pose && Math.hypot(x - pose.x, y - pose.y, z - pose.z) > 2
    if (pose) {
      this.shade.position.set(pose.x, pose.y, pose.z)
      this.shade.rotation.set(pose.pitch, -pose.yaw, pose.roll, 'YXZ')
      this.tint.opacity = Math.min(0.54, Math.max(0, (Math.hypot(x - pose.x, y - pose.y, z - pose.z) - 2) * 0.12))
    }
    return blend(this.previous!, run.state, fraction)
  }
}
