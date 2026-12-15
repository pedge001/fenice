import '@fontsource/cinzel/500.css'
import '@fontsource/cinzel/600.css'
import './styles.css'
import { registerSW } from 'virtual:pwa-register'
import { Game } from './game/Game'
import { mountTune } from './game/tune'
import { RoomSession } from './net/session'
import type { SeatInfo } from './net/types'

registerSW({ immediate: true })

const canvas = document.querySelector<HTMLCanvasElement>('#view')
const stick = document.querySelector<HTMLElement>('#stick')
const stickThumb = document.querySelector<HTMLElement>('#stick-thumb')
const thrust = document.querySelector<HTMLElement>('#thrust')
const brake = document.querySelector<HTMLElement>('#brake')
const boost = document.querySelector<HTMLElement>('#boost')
const pass = document.querySelector<HTMLElement>('#pass')
const bat = document.querySelector<HTMLElement>('#bat')
const seeker = document.querySelector<HTMLElement>('#seeker')
const shoot = document.querySelector<HTMLElement>('#shoot')
const shootFill = document.querySelector<HTMLElement>('#shoot-fill')
const scoreNum = document.querySelector<HTMLElement>('#score-num')
const goal = document.querySelector<HTMLElement>('#goal')
const role = document.querySelector<HTMLElement>('#role')
const mark = document.querySelector<HTMLElement>('#mote-mark')
const matchEnd = document.querySelector<HTMLElement>('#match-end')
const incoming = document.querySelector<HTMLElement>('#incoming')
const loading = document.querySelector<HTMLElement>('#loading')
const bar = document.querySelector<HTMLElement>('#load-bar')
const status = document.querySelector<HTMLElement>('#load-status')
const speedNum = document.querySelector<HTMLElement>('#speed-num')
const boostFill = document.querySelector<HTMLElement>('#boost-fill')
const stall = document.querySelector<HTMLElement>('#stall')
const veil = document.querySelector<HTMLElement>('#reset-veil')
const hint = document.querySelector<HTMLElement>('#hint')
const sound = document.querySelector<HTMLButtonElement>('#sound')

if (!canvas || !stick || !stickThumb || !thrust || !brake || !boost || !pass || !bat || !seeker || !shoot || !loading || !bar || !status) {
  throw new Error('Fenice markup missing')
}

const params = new URLSearchParams(location.search)
const touchUi =
  params.has('touch') ||
  matchMedia('(pointer: coarse)').matches ||
  matchMedia('(hover: none)').matches
document.body.classList.toggle('touch-ui', touchUi)
if (hint) {
  hint.textContent = touchUi
    ? 'Drag the sky to look · Lift pad · Thrust, Brake, Boost · Shoot · Pass switches to your teammate · Bat · Seeker'
    : 'Click to look · W thrust · S brake · A D slide · Space up · Shift boost · Hold F to shoot · E passes and switches · Q bats · V seeker'
}
if (params.has('shot')) hint?.classList.add('is-gone')
const tune = mountTune()

function setProgress(n: number, label: string): void {
  if (!bar || !loading || !status) return
  const p = Math.max(0, Math.min(1, n))
  bar.style.transform = `scaleX(${p})`
  loading.setAttribute('aria-valuenow', String(Math.round(p * 100)))
  status.textContent = label
}

setProgress(0.12, 'Binding the broom')

const roomCard = document.querySelector<HTMLElement>('#room')
const roomTitle = document.querySelector<HTMLElement>('#room-title')
const roomStatus = document.querySelector<HTMLElement>('#room-status')
const roomCreate = document.querySelector<HTMLButtonElement>('#room-create')
const roomForm = document.querySelector<HTMLFormElement>('#room-join-form')
const roomCodeInput = document.querySelector<HTMLInputElement>('#room-code-input')
const roomSeats = document.querySelector<HTMLElement>('#room-seats')
const roomFly = document.querySelector<HTMLButtonElement>('#room-fly')
const roomLeave = document.querySelector<HTMLButtonElement>('#room-leave')
const roomChip = document.querySelector<HTMLButtonElement>('#room-chip')
document.body.classList.add('room-open')

const started = performance.now()
const game = new Game(canvas, stick, stickThumb, thrust, brake, boost, pass, shoot, bat, seeker, (info) => {
  if (speedNum) speedNum.textContent = String(Math.round(info.speed))
  if (scoreNum) scoreNum.textContent = String(info.score)
  if (role) {
    if (info.matchOver) role.textContent = info.role === 'seeker' ? 'Seeker' : ''
    else if (info.snitchLive && info.role === 'seeker') role.textContent = `Seeker · Snitch ${Math.round(info.snitchSpeed)}`
    else if (info.snitchLive) role.textContent = `Snitch ${Math.round(info.snitchSpeed)}`
    else role.textContent = info.role === 'seeker' ? 'Seeker' : ''
  }
  if (goal) {
    const caught = info.catch > 0
    goal.textContent = caught ? 'Caught' : info.goal > 0 ? 'Goal' : ''
    const fade = caught ? info.catch : info.goal
    goal.style.opacity = fade > 0 ? String(Math.min(1, fade)) : '0'
  }
  seeker.classList.toggle('is-on', info.role === 'seeker')
  seeker.setAttribute('aria-pressed', info.role === 'seeker' ? 'true' : 'false')
  document.body.classList.toggle('is-seeker', info.role === 'seeker')
  matchEnd?.classList.toggle('is-on', info.matchOver)
  if (mark) {
    const spot = info.mark
    const show = !!spot && (spot.dist > 4 || !spot.inView)
    mark.classList.toggle('is-on', show)
    if (spot && show) {
      const maxY = touchUi ? 0.48 : 0.82
      const x = Math.min(0.92, Math.max(0.08, spot.x))
      const y = Math.min(maxY, Math.max(0.12, spot.y))
      mark.style.left = `${x * 100}%`
      mark.style.top = `${y * 100}%`
      mark.classList.toggle('is-edge', !spot.inView)
    }
  }
  if (incoming) {
    const show = info.warn > 0 || info.flash > 0
    incoming.classList.toggle('is-on', show)
    incoming.textContent = info.warn > 0 ? 'Incoming' : ''
    const warnFade = info.warn > 0 ? Math.min(1, info.warn / 0.4) : 0
    const hitFade = info.flash > 0 ? Math.min(1, info.flash / 0.35) : 0
    incoming.style.opacity = show ? String(Math.max(warnFade, hitFade)) : '0'
  }
  if (shootFill) shootFill.style.transform = `scaleX(${info.charge})`
  if (shoot) shoot.classList.toggle('is-hot', info.charge > 0.02)
  if (boostFill) boostFill.style.transform = `scaleY(${Math.max(0.04, info.boost)})`
  if (stall) stall.style.opacity = info.stall > 0.25 ? String(info.stall) : '0'
  if (veil) veil.style.opacity = info.reset > 0 ? String(Math.min(1, info.reset * 1.4)) : '0'
  if (boost) boost.classList.toggle('is-hot', info.boosting)
  tune?.stats(info)
})

document.querySelector('#again')?.addEventListener('click', () => game.rematch())

sound?.addEventListener('click', () => {
  const on = game.toggleSound()
  sound.setAttribute('aria-pressed', on ? 'true' : 'false')
  sound.setAttribute('aria-label', on ? 'Wind sound on' : 'Wind sound off')
  sound.textContent = on ? 'Wind' : 'Mute'
})

window.setTimeout(() => hint?.classList.add('is-gone'), 6500)

const reasonText: Record<string, string> = {
  unknown: 'No room with that code.',
  full: 'That room is full.',
  busy: 'Leave this room first.',
}

let selfId = ''
let roomCode = ''

function setCollapsed(collapsed: boolean): void {
  roomCard?.classList.toggle('is-collapsed', collapsed)
  document.body.classList.toggle('room-open', !collapsed)
  if (roomChip) roomChip.hidden = !collapsed
}

function showLobby(message: string): void {
  selfId = ''
  roomCode = ''
  game.leaveOnline()
  if (roomTitle) {
    roomTitle.textContent = 'Open a room'
    roomTitle.classList.remove('is-code')
    roomTitle.removeAttribute('aria-label')
  }
  if (roomStatus) roomStatus.textContent = message
  if (roomCreate) roomCreate.hidden = false
  if (roomForm) roomForm.hidden = false
  if (roomSeats) {
    roomSeats.hidden = true
    roomSeats.replaceChildren()
  }
  if (roomFly) roomFly.hidden = true
  if (roomLeave) roomLeave.hidden = true
  if (roomChip) roomChip.hidden = true
  setCollapsed(false)
}

function renderSeats(seats: SeatInfo[]): void {
  if (!roomSeats) return
  roomSeats.hidden = false
  roomSeats.replaceChildren()
  for (let seat = 0; seat < 4; seat++) {
    const who = seats.find((item) => item.seat === seat)
    const li = document.createElement('li')
    if (who && who.id === selfId) li.classList.add('is-you')
    li.textContent = who ? `Seat ${seat + 1} · ${who.id === selfId ? 'You' : 'Flyer'}` : `Seat ${seat + 1} · Open`
    roomSeats.append(li)
  }
}

function showRoom(code: string, seat: number, seats: SeatInfo[]): void {
  roomCode = code
  if (roomTitle) {
    roomTitle.textContent = code
    roomTitle.classList.add('is-code')
    roomTitle.setAttribute('aria-label', `Room code ${code}`)
  }
  if (roomStatus) roomStatus.textContent = `You are in seat ${seat + 1} of 4. Share the code.`
  if (roomCreate) roomCreate.hidden = true
  if (roomForm) roomForm.hidden = true
  if (roomFly) roomFly.hidden = false
  if (roomLeave) roomLeave.hidden = false
  if (roomChip) roomChip.textContent = `${code} · seat ${seat + 1}`
  renderSeats(seats)
  setCollapsed(false)
}

const session = new RoomSession({
  onWelcome: (msg) => {
    selfId = msg.playerId
    game.enterOnline(msg.playerId, msg.seat)
    showRoom(msg.code, msg.seat, msg.seats)
  },
  onRoom: (msg) => {
    if (!selfId || msg.code !== roomCode) return
    const mine = msg.seats.find((seat) => seat.id === selfId)
    if (roomStatus && mine) roomStatus.textContent = `You are in seat ${mine.seat + 1} of 4. Share the code.`
    if (roomChip && mine) roomChip.textContent = `${msg.code} · seat ${mine.seat + 1}`
    renderSeats(msg.seats)
  },
  onState: (msg) => {
    game.applyNetState(msg.riders)
  },
  onLeft: () => {
    showLobby('Create a room and share the code, or join with one. Four seats.')
  },
  onError: (reason) => {
    if (selfId && reason === 'busy') return
    if (roomStatus) roomStatus.textContent = reasonText[reason] ?? 'The room could not be opened.'
  },
  onClose: () => {
    showLobby('The connection dropped. Create or join again.')
  },
})

game.bindNet((cmd, seq) => session.sendInput(cmd, seq))

roomCreate?.addEventListener('click', () => {
  if (roomStatus) roomStatus.textContent = 'Opening a room…'
  session.create()
})

roomForm?.addEventListener('submit', (event) => {
  event.preventDefault()
  const code = roomCodeInput?.value ?? ''
  if (!code.trim()) {
    if (roomStatus) roomStatus.textContent = 'Enter a four-character code.'
    return
  }
  if (roomStatus) roomStatus.textContent = 'Joining…'
  session.join(code)
})

roomLeave?.addEventListener('click', () => {
  session.leave()
})

roomFly?.addEventListener('click', () => setCollapsed(true))
roomChip?.addEventListener('click', () => setCollapsed(false))

async function boot(): Promise<void> {
  setProgress(0.46, 'Setting the hoops')
  await game.prepared
  setProgress(0.82, 'Warming the sky')
  game.start()
  await game.ready
  const wait = Math.max(0, 700 - (performance.now() - started))
  await new Promise((resolve) => window.setTimeout(resolve, wait))
  setProgress(1, 'Rise')
  loading?.classList.add('is-done')
  window.setTimeout(() => loading?.remove(), 600)
}

boot().catch((err: unknown) => {
  console.error(err)
  status.textContent = 'Could not start flight'
})
