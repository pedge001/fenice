import '@fontsource/cinzel/500.css'
import '@fontsource/cinzel/600.css'
import './styles.css'
import { registerSW } from 'virtual:pwa-register'
import { drills, type Drill } from './game/training'
import { MATCH, planBySeat, roleLabel, TEAM_NAME } from './game/match-plan'
import { Game, type FrameInfo } from './game/Game'
import { QUAFFLE } from './game/quaffle'
import { FLIGHT } from './game/flight'
import { DEFENSE } from './game/defense'
import { mountTune } from './game/tune'
import { RoomSession } from './net/session'
import type { AiLevel, SeatInfo } from './net/types'

registerSW({ immediate: true })

const canvas = document.querySelector<HTMLCanvasElement>('#view')
const stick = document.querySelector<HTMLElement>('#stick')
const stickThumb = document.querySelector<HTMLElement>('#stick-thumb')
const thrust = document.querySelector<HTMLElement>('#thrust')
const brake = document.querySelector<HTMLElement>('#brake')
const boost = document.querySelector<HTMLElement>('#boost')
const pass = document.querySelector<HTMLElement>('#pass')
const bat = document.querySelector<HTMLElement>('#bat')
const tackle = document.querySelector<HTMLElement>('#tackle')
const defend = document.querySelector<HTMLElement>('#defend')
const tackleMark = document.querySelector<HTMLElement>('#tackle-mark')
const seeker = document.querySelector<HTMLElement>('#seeker')
const shoot = document.querySelector<HTMLElement>('#shoot')
const shootFill = document.querySelector<HTMLElement>('#shoot-fill')
const chargeMeter = document.querySelector<HTMLElement>('#charge-meter')
const chargeFill = document.querySelector<HTMLElement>('#charge-fill')
const scoreNum = document.querySelector<HTMLElement>('#score-num')
const scoreLine = document.querySelector<HTMLElement>('#score')
const matchBar = document.querySelector<HTMLElement>('#match-bar')
const scoreEmber = document.querySelector<HTMLElement>('#score-ember')
const scoreIndigo = document.querySelector<HTMLElement>('#score-indigo')
const clock = document.querySelector<HTMLElement>('#clock')
const countdown = document.querySelector<HTMLElement>('#countdown')
const endTitle = document.querySelector<HTMLElement>('#end-title')
const endScore = document.querySelector<HTMLElement>('#end-score')
const endWhy = document.querySelector<HTMLElement>('#end-why')
const goal = document.querySelector<HTMLElement>('#goal')
const role = document.querySelector<HTMLElement>('#role')
const mark = document.querySelector<HTMLElement>('#mote-mark')
const ballMarks = document.querySelector<HTMLElement>('#ball-marks')
const mateMark = document.querySelector<HTMLElement>('#mate-mark')
const mateArrow = document.querySelector<HTMLElement>('#mate-mark .mate-arrow')
const matchEnd = document.querySelector<HTMLElement>('#match-end')
const incoming = document.querySelector<HTMLElement>('#incoming')
const loading = document.querySelector<HTMLElement>('#loading')
const bar = document.querySelector<HTMLElement>('#load-bar')
const status = document.querySelector<HTMLElement>('#load-status')
const speedNum = document.querySelector<HTMLElement>('#speed-num')
const boostFill = document.querySelector<HTMLElement>('#boost-fill')
const boostMeter = document.querySelector<HTMLElement>('#boost-meter')
const stall = document.querySelector<HTMLElement>('#stall')
const veil = document.querySelector<HTMLElement>('#reset-veil')
const hint = document.querySelector<HTMLElement>('#hint')
const sound = document.querySelector<HTMLButtonElement>('#sound')

if (
  !canvas ||
  !stick ||
  !stickThumb ||
  !thrust ||
  !brake ||
  !boost ||
  !pass ||
  !bat ||
  !tackle ||
  !defend ||
  !seeker ||
  !shoot ||
  !loading ||
  !bar ||
  !status
) {
  throw new Error('Fenice markup missing')
}

const params = new URLSearchParams(location.search)
const touchUi = params.has('touch') || matchMedia('(pointer: coarse)').matches || matchMedia('(hover: none)').matches
document.body.classList.toggle('touch-ui', touchUi)
if (hint) {
  hint.textContent = touchUi
    ? 'Drag the sky to look · Lift pad · 180° turn · Thrust · Hold Brake to hover · Boost · Shoot · Aim at a teammate to pass · Bat · Tackle · Hold Defend'
    : 'Click to look · W thrust · Z turn around · G ball cam · Hold S to brake and hover · A D slide · Space up · Shift boost · Hold F to shoot · E passes to the marked rider · Q bats · T tackles · Hold R to defend · V seeker'
}
if (params.has('shot')) hint?.classList.add('is-gone')
if (chargeMeter) {
  chargeMeter.style.setProperty('--sweet', `${(QUAFFLE.shotFullHold / QUAFFLE.shotOverHold) * 100}%`)
}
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
const roomPick = document.querySelector<HTMLElement>('#room-pick')
const roomLevel = document.querySelector<HTMLElement>('#room-level')
const roomStart = document.querySelector<HTMLButtonElement>('#room-start')
const roomFly = document.querySelector<HTMLButtonElement>('#room-fly')
const roomLeave = document.querySelector<HTMLButtonElement>('#room-leave')
const roomChip = document.querySelector<HTMLButtonElement>('#room-chip')
document.body.classList.add('room-open')

const started = performance.now()

function paintBalls(cues: { id: string; kind: string; label: string; x: number; y: number; angle: number }[]): void {
  if (!ballMarks) return
  const seen = new Set<string>()
  for (const cue of cues) {
    seen.add(cue.id)
    let node = ballMarks.querySelector<HTMLElement>(`[data-ball="${cue.id}"]`)
    if (!node) {
      node = document.createElement('div')
      node.className = 'ball-chip'
      node.dataset.ball = cue.id
      const chevron = document.createElement('span')
      chevron.className = 'ball-chevron'
      const name = document.createElement('span')
      name.className = 'ball-name'
      node.append(chevron, name)
      ballMarks.append(node)
    }
    node.classList.toggle('is-quaffle', cue.kind === 'quaffle')
    node.classList.toggle('is-snitch', cue.kind === 'snitch')
    node.classList.toggle('is-iron', cue.kind === 'iron')
    node.style.left = `${cue.x * 100}%`
    node.style.top = `${cue.y * 100}%`
    const chevron = node.querySelector<HTMLElement>('.ball-chevron')
    const name = node.querySelector<HTMLElement>('.ball-name')
    if (chevron) chevron.style.transform = `rotate(${cue.angle + Math.PI / 4}rad)`
    if (name && name.textContent !== cue.label) name.textContent = cue.label
  }
  for (const node of ballMarks.querySelectorAll<HTMLElement>('[data-ball]')) {
    if (!seen.has(node.dataset.ball ?? '')) node.remove()
  }
}

function formatClock(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds - 1e-4))
  const mins = Math.floor(whole / 60)
  const rest = whole % 60
  return `${mins}:${rest.toString().padStart(2, '0')}`
}

const ownership = document.querySelector<HTMLElement>('#ownership')!
const lesson = document.querySelector<HTMLElement>('#lesson')!
const guide = document.querySelector<HTMLElement>('#guide')!
const dots = Array.from({ length: 16 }, () => guide.appendChild(document.createElement('i')))
const results = document.querySelector<HTMLTableElement>('#results')!
const drillNames = Object.keys(drills) as Drill[]
function loadingError(message: string) {
  status!.textContent = message
  const retry = document.querySelector<HTMLButtonElement>('#retry-load')!
  retry.hidden = false
  retry.onclick = () => location.reload()
}
let game: Game
try {
  game = new Game(
    canvas,
    stick,
    stickThumb,
    thrust,
    brake,
    boost,
    pass,
    shoot,
    bat,
    seeker,
    tackle,
    defend,
    paintFrame,
  )
} catch (error) {
  loadingError('The arena needs WebGL 2. Enable graphics acceleration or try a different browser.')
  throw error
}

function paintFrame(info: FrameInfo) {
  if (speedNum) speedNum.textContent = String(Math.round(info.speed))
  const live = info.match
  const practice = game.practice
  if (practice) {
    const label = practice.drill + ' · ' + (practice.result || drills[practice.drill])
    const title = lesson.querySelector('strong')!
    if (title.textContent !== label) title.textContent = label
    lesson.classList.toggle('success', practice.result === 'Complete')
  }
  if (ownership.textContent !== info.owner) ownership.textContent = info.owner
  ownership.classList.toggle('mine', info.carried)
  guide.classList.toggle('lead', info.lead)
  guide.classList.toggle('wide', info.charge > QUAFFLE.shotFullHold / QUAFFLE.shotOverHold)
  dots.forEach((dot, i) => {
    const p = info.guide[i]
    dot.hidden = !p
    if (!p) return
    dot.style.left = p.x * 100 + '%'
    dot.style.top = p.y * 100 + '%'
    dot.style.opacity = String(1 - i * 0.035)
  })
  if (info.stats && results.hidden) {
    const body = results.tBodies[0]
    body.replaceChildren()
    info.stats.forEach((s, i) => {
      const row = body.insertRow()
      const plan = planBySeat(i)
      row.classList.toggle('indigo', plan.team === 1)
      const name = TEAM_NAME[plan.team] + ' ' + roleLabel(plan.role)
      for (const v of [name, s.goals, s.assists, s.steals, s.saves, s.catches]) row.insertCell().textContent = String(v)
    })
  }
  results.hidden = !info.stats
  if (scoreLine) scoreLine.hidden = !!live
  if (matchBar) matchBar.hidden = !live || !!practice
  if (live && scoreEmber && scoreIndigo && clock) {
    scoreEmber.textContent = `Ember ${live.scores[0]}`
    scoreIndigo.textContent = `Indigo ${live.scores[1]}`
    clock.textContent = formatClock(live.clock)
  } else if (scoreNum) scoreNum.textContent = String(info.score)
  if (countdown) {
    const show = live?.phase === 'countdown'
    countdown.classList.toggle('is-on', show)
    countdown.textContent = show ? String(Math.max(1, Math.ceil(live.countdown))) : ''
  }
  if (role) {
    if (live) {
      const side = live.team === 0 ? 'Ember' : 'Indigo'
      const extra =
        live.phase === 'extra'
          ? 'Extra'
          : live.clock <= MATCH.finalWindow
            ? 'Final catch'
            : info.respawn > 0
              ? 'Return ' + formatClock(info.respawn)
              : ''
      const mote = live.snitchLive ? `Spark ${Math.round(live.snitchSpeed)}` : ''
      role.textContent = [side, live.roleLabel, live.banner || extra, mote].filter(Boolean).join(' · ')
    } else if (info.matchOver) role.textContent = info.role === 'seeker' ? 'Seeker' : ''
    else if (info.snitchLive && info.role === 'seeker')
      role.textContent = `Seeker · Spark ${Math.round(info.snitchSpeed)}`
    else if (info.snitchLive) role.textContent = `Spark ${Math.round(info.snitchSpeed)}`
    else role.textContent = info.role === 'seeker' ? 'Seeker' : ''
  }
  if (goal) {
    const caught = info.catch > 0
    const banner = live?.banner && info.goal <= 0 && info.catch <= 0 ? live.banner : ''
    const scoring = !caught && info.goal > 0
    goal.classList.toggle('scoring', scoring)
    goal.classList.toggle('indigo', (caught ? live?.catchTeam : live?.goalTeam) === 1)
    const side = live ? (live.goalTeam === 1 ? 'Indigo' : 'Ember') : 'Goal'
    goal.textContent = caught
      ? live
        ? (live.catchTeam === 1 ? 'Indigo' : 'Ember') + ' +' + live.catchPoints
        : 'Caught'
      : scoring
        ? side + ' +10'
        : banner
    const fade = caught ? info.catch : info.goal > 0 ? info.goal : banner ? 1 : 0
    goal.style.opacity = fade > 0 ? String(Math.min(1, fade)) : '0'
  }
  if (tackleMark) {
    const open = info.tackle > 0.02
    const recovering = info.tackleCool > 0
    const title = tackleMark.querySelector('span')!
    title.textContent = recovering ? 'Ready in ' + info.tackleCool.toFixed(1) + 's' : 'Tackle'
    tackleMark.classList.toggle('is-on', open || recovering)
    tackleMark.style.setProperty('--tackle', String(recovering ? 1 - info.tackleCool / DEFENSE.stealCooldown : Math.min(1, info.tackle / DEFENSE.stealWindow)))
    tackleMark.setAttribute('aria-hidden', open || recovering ? 'false' : 'true')
  }
  tackle?.classList.toggle('is-live', info.tackle > 0.02)
  defend?.classList.toggle('is-live', info.defend > 0.02)
  seeker?.classList.toggle('is-on', info.role === 'seeker')
  seeker?.setAttribute('aria-pressed', info.role === 'seeker' ? 'true' : 'false')
  document.body.classList.toggle('is-seeker', !live && info.role === 'seeker')
  document.body.classList.toggle('match-on', !!live)
  const over = live ? live.phase === 'over' : info.matchOver
  if (over && document.pointerLockElement) document.exitPointerLock()
  matchEnd?.classList.toggle('is-on', over)
  if (over && live && endTitle && endScore && endWhy) {
    endScore.textContent = `Ember ${live.scores[0]} · Indigo ${live.scores[1]}`
    const name = live.winner === 0 ? 'Ember' : live.winner === 1 ? 'Indigo' : ''
    if (live.reason === 'draw' || live.winner < 0) {
      endTitle.textContent = 'Draw'
      endWhy.textContent = 'Level after extra time'
    } else if (live.reason === 'snitch') {
      endTitle.textContent = `${name} wins`
      endWhy.textContent = 'Spark caught'
    } else if (live.reason === 'extra') {
      endTitle.textContent = `${name} wins`
      endWhy.textContent = 'Scored in extra time'
    } else {
      endTitle.textContent = `${name} wins`
      endWhy.textContent = 'Time'
    }
  } else if (over && endTitle && endScore && endWhy) {
    endTitle.textContent = 'Match over'
    endScore.textContent = ''
    endWhy.textContent = 'Caught'
  }
  if (mark) {
    const spot = info.mark
    const show = !!spot && spot.inView && spot.dist > 4
    mark.classList.toggle('is-on', show)
    mark.classList.remove('is-edge')
    if (spot && show) {
      const maxY = touchUi ? 0.48 : 0.82
      const x = Math.min(0.92, Math.max(0.08, spot.x))
      const y = Math.min(maxY, Math.max(0.12, spot.y))
      mark.style.left = `${x * 100}%`
      mark.style.top = `${y * 100}%`
    }
  }
  paintBalls(info.balls)
  if (mateMark && mateArrow) {
    const cue = info.mate
    mateMark.classList.toggle('is-on', !!cue)
    mateMark.classList.toggle('is-edge', !!cue && !cue.inView)
    mateMark.classList.toggle('is-pass', !!cue?.pass)
    mateMark.classList.toggle('is-indigo', cue?.team === 1)
    if (cue) {
      mateMark.style.left = `${cue.x * 100}%`
      mateMark.style.top = `${cue.y * 100}%`
      mateArrow.style.transform = `rotate(${cue.angle}rad)`
    }
  }
  if (incoming) {
    const show = info.warn > 0 || info.flash > 0 || !!info.threat
    incoming.classList.toggle('is-on', show)
    incoming.textContent = info.threat || (info.warn > 0 ? 'Iron incoming' : '')
    const warnFade = info.warn > 0 ? Math.min(1, info.warn / 0.4) : 0
    const hitFade = info.flash > 0 ? Math.min(1, info.flash / 0.35) : 0
    incoming.style.opacity = show ? String(Math.max(warnFade, hitFade, info.threat ? 1 : 0)) : '0'
  }
  if (shootFill) shootFill.style.transform = `scaleX(${info.charge})`
  if (shoot) shoot.classList.toggle('is-hot', info.charge > 0.02)
  if (chargeMeter && chargeFill) {
    const on = info.charge > 0.01
    const sweet = QUAFFLE.shotFullHold / QUAFFLE.shotOverHold
    const hold = info.charge * QUAFFLE.shotOverHold
    chargeMeter.dataset.shot = hold < QUAFFLE.shotMinHold ? 'Hold' :
      hold < QUAFFLE.shotFullHold - 0.065 ? 'Quick' :
      hold <= QUAFFLE.shotFullHold + 0.035 ? 'Release' : 'Overcharged'
    chargeMeter.classList.toggle('is-on', on)
    chargeMeter.classList.toggle('is-hot', info.charge > sweet + 0.001)
    chargeFill.style.transform = `scaleX(${info.charge})`
    chargeMeter.setAttribute('aria-hidden', on ? 'false' : 'true')
  }
  if (boostFill) boostFill.style.transform = `scaleY(${Math.max(0.04, info.boost)})`
  if (boostMeter) boostMeter.classList.toggle('is-locked', info.boost <= FLIGHT.boostFloor)
  if (stall) {
    const label = info.hovering ? 'Hover' : 'Stall'
    if (stall.textContent !== label) stall.textContent = label
    stall.style.opacity = info.hovering ? '1' : info.stall > 0.25 ? String(info.stall) : '0'
  }
  if (veil) veil.style.opacity = info.reset > 0 ? String(Math.min(1, info.reset * 1.4)) : '0'
  if (boost) boost.classList.toggle('is-hot', info.boosting)
  tune?.stats(info)
}

document.querySelector('#again')?.addEventListener('click', () => {
  if (game.solo) {
    game.startSolo(game.solo.level)
    setCollapsed(true)
  } else if (game.inMatch()) session.rematch()
  else game.rematch()
})

sound?.addEventListener('click', () => {
  const on = game.toggleSound()
  sound.setAttribute('aria-pressed', on ? 'true' : 'false')
  sound.setAttribute('aria-label', on ? 'Game sound on' : 'Game sound off')
  sound.textContent = on ? 'Sound' : 'Muted'
})

hint?.classList.add('is-gone')

const reasonText: Record<string, string> = {
  unknown: 'No room with that code.',
  full: 'That room is full.',
  busy: 'Leave this room first.',
  taken: 'That seat is taken.',
  closed: 'The match has already started.',
}

const invite = document.querySelector<HTMLButtonElement>('#invite')!
const soloPlay = document.querySelector<HTMLButtonElement>('#solo-play')!
const joinButton = document.querySelector<HTMLButtonElement>('#room-join')!
const academy = document.querySelector<HTMLElement>('#academy')!
const fromInvite = params.get('room')?.toUpperCase()
if (fromInvite && /^[A-Z0-9]{4}$/.test(fromInvite) && roomCodeInput && roomStatus) {
  roomCodeInput.value = fromInvite
  roomStatus.textContent = 'You have an invite to ' + fromInvite + '. Select Join to take a seat.'
}

function pendingRoom(pending: boolean) {
  if (roomCreate) roomCreate.disabled = pending
  joinButton.disabled = soloPlay.disabled = pending
  academy.inert = pending
}

let selfId = ''
let selfSeat = 0
let roomCode = ''
let pickTeam: 0 | 1 = 0
let pickRole: 'field' | 'seeker' = 'field'
let aiLevel: AiLevel = 'normal'
let confirmedLevel: AiLevel = 'normal'
let levelLocked = false
let matchStarted = false

function levelName(level: AiLevel): string {
  if (level === 'easy') return 'Easy'
  if (level === 'hard') return 'Hard'
  return 'Normal'
}

function takeLevel(value: unknown): AiLevel {
  if (value === 'easy' || value === 'hard' || value === 'normal') return value
  return 'normal'
}

function seatJob(seat: number): { team: 0 | 1; role: 'field' | 'seeker' } {
  return { team: seat < 2 ? 0 : 1, role: seat % 2 === 0 ? 'field' : 'seeker' }
}

function roleTitle(role: 'field' | 'seeker'): string {
  return role === 'seeker' ? 'Seeker' : 'Field'
}

function paintLevel(): void {
  document.querySelectorAll<HTMLButtonElement>('#pick-level button').forEach((button) => {
    const on = button.dataset.level === aiLevel
    button.classList.toggle('is-on', on)
    button.setAttribute('aria-pressed', on ? 'true' : 'false')
    button.disabled = levelLocked
  })
}

function paintPick(): void {
  document.querySelectorAll<HTMLButtonElement>('#pick-team button').forEach((button) => {
    const on = Number(button.dataset.team) === pickTeam
    button.classList.toggle('is-on', on)
    button.setAttribute('aria-pressed', on ? 'true' : 'false')
  })
  document.querySelectorAll<HTMLButtonElement>('#pick-role button').forEach((button) => {
    const on = button.dataset.role === pickRole
    button.classList.toggle('is-on', on)
    button.setAttribute('aria-pressed', on ? 'true' : 'false')
  })
}

function setCollapsed(collapsed: boolean): void {
  if (collapsed && document.activeElement instanceof HTMLElement) document.activeElement.blur()
  if (!collapsed && document.pointerLockElement) document.exitPointerLock()
  roomCard?.classList.toggle('is-collapsed', collapsed)
  document.body.classList.toggle('room-open', !collapsed)
  if (roomChip) roomChip.hidden = !collapsed
}

function showLobby(message: string): void {
  pendingRoom(false)
  invite.hidden = true
  selfId = ''
  roomCode = ''
  matchStarted = false
  levelLocked = false
  aiLevel = 'normal'
  confirmedLevel = 'normal'
  delete document.body.dataset.room
  game.leaveOnline()
  if (roomTitle) {
    roomTitle.textContent = 'Play a match'
    roomTitle.classList.remove('is-code')
    roomTitle.removeAttribute('aria-label')
  }
  if (roomStatus) roomStatus.textContent = message
  if (roomCreate) roomCreate.hidden = false
  if (roomForm) roomForm.hidden = false
  if (roomPick) roomPick.hidden = true
  if (roomLevel) roomLevel.hidden = true
  paintLevel()
  if (roomSeats) {
    roomSeats.hidden = true
    roomSeats.replaceChildren()
  }
  if (roomStart) roomStart.hidden = true
  if (roomFly) roomFly.hidden = true
  if (roomLeave) roomLeave.hidden = true
  if (roomChip) roomChip.hidden = true
  setCollapsed(false)
}

function seatLabel(seat: number, who: SeatInfo | undefined): string {
  const job = who ? { team: who.team, role: who.role } : seatJob(seat)
  const side = job.team === 0 ? 'Ember' : 'Indigo'
  const roleName = roleLabel(job.role)
  let name = 'Open'
  if (who) {
    if (who.id === selfId) name = 'You'
    else if (who.bot) name = job.team === seatJob(selfSeat).team ? 'AI teammate' : 'AI'
    else name = 'Flyer'
  }
  return `${side} · ${roleName} · ${name}`
}

function renderSeats(seats: SeatInfo[]): void {
  if (!roomSeats) return
  roomSeats.hidden = false
  roomSeats.replaceChildren()
  for (let seat = 0; seat < Math.max(4, seats.length); seat++) {
    const who = seats.find((item) => item.seat === seat)
    const li = document.createElement('li')
    if (who && who.id === selfId) li.classList.add('is-you')
    li.textContent = seatLabel(seat, who)
    roomSeats.append(li)
  }
}

function showRoom(code: string, seat: number, seats: SeatInfo[]): void {
  pendingRoom(false)
  invite.hidden = false
  invite.textContent = 'Copy invite link'
  roomCode = code
  document.body.dataset.room = code
  selfSeat = seat
  const job = seatJob(seat)
  pickTeam = job.team
  pickRole = job.role
  paintPick()
  if (roomTitle) {
    roomTitle.textContent = code
    roomTitle.classList.add('is-code')
    roomTitle.setAttribute('aria-label', `Room code ${code}`)
  }
  if (roomStatus) {
    const side = job.team === 0 ? 'Ember' : 'Indigo'
    roomStatus.textContent = matchStarted
      ? `You are ${side} ${roleTitle(job.role)}. Empty seats are ${levelName(aiLevel)} AI.`
      : `You are ${side} ${roleTitle(job.role)}. Empty seats use ${levelName(aiLevel)}. Share the code, then start.`
  }
  if (roomCreate) roomCreate.hidden = true
  if (roomForm) roomForm.hidden = true
  if (roomPick) roomPick.hidden = matchStarted
  if (roomLevel) roomLevel.hidden = false
  paintLevel()
  if (roomStart) roomStart.hidden = matchStarted
  if (roomFly) { roomFly.hidden = false; roomFly.textContent = 'Look' }
  if (roomLeave) roomLeave.hidden = false
  if (roomChip) roomChip.textContent = code
  renderSeats(seats)
  setCollapsed(false)
}

const session = new RoomSession({
  onWelcome: (msg) => {
    selfId = msg.playerId
    selfSeat = msg.seat
    matchStarted = false
    levelLocked = false
    aiLevel = takeLevel(msg.level)
    confirmedLevel = aiLevel
    game.enterOnline(msg.playerId, msg.seat)
    showRoom(msg.code, msg.seat, msg.seats)
  },
  onRoom: (msg) => {
    if (!selfId || msg.code !== roomCode) return
    aiLevel = takeLevel(msg.level)
    confirmedLevel = aiLevel
    paintLevel()
    const mine = msg.seats.find((seat) => seat.id === selfId)
    if (mine) selfSeat = mine.seat
    if (msg.seats.some((seat) => seat.bot) && !matchStarted) {
      matchStarted = true
      invite.hidden = true
      setCollapsed(true)
    }
    if (roomStatus && mine && !matchStarted) {
      const job = seatJob(mine.seat)
      const side = job.team === 0 ? 'Ember' : 'Indigo'
      roomStatus.textContent = `You are ${side} ${roleTitle(job.role)}. Empty seats use ${levelName(aiLevel)}. Share the code, then start.`
    }
    if (roomStatus && mine && matchStarted) {
      const job = seatJob(mine.seat)
      const side = job.team === 0 ? 'Ember' : 'Indigo'
      roomStatus.textContent = `You are ${side} ${roleTitle(job.role)}. Empty seats are ${levelName(aiLevel)} AI.`
    }
    if (matchStarted) {
      if (roomPick) roomPick.hidden = true
      if (roomStart) roomStart.hidden = true
      if (roomFly) { roomFly.hidden = false; roomFly.textContent = 'Resume' }
    }
    renderSeats(msg.seats)
  },
  onSeat: (msg) => {
    selfSeat = msg.seat
    pickTeam = msg.team
    pickRole = msg.role
    paintPick()
    game.retargetSeat(msg.seat)
    if (roomStatus) {
      const side = msg.team === 0 ? 'Ember' : 'Indigo'
      roomStatus.textContent = `You are ${side} ${roleTitle(msg.role)}. Empty seats use ${levelName(aiLevel)}. Share the code, then start.`
    }
  },
  onState: (msg) => {
    if (msg.match) {
      const locked = msg.match.phase !== 'over'
      const opened = !matchStarted
      matchStarted = true
      if (opened || locked !== levelLocked) {
        levelLocked = locked
        paintLevel()
        if (roomPick) roomPick.hidden = true
        if (roomStart) roomStart.hidden = true
        if (roomFly) { roomFly.hidden = false; roomFly.textContent = 'Resume' }
        if (locked) setCollapsed(true)
        if (roomLevel) roomLevel.hidden = false
      }
    }
    game.applyNetState(msg)
  },
  onLeft: () => {
    showLobby('Five riders per side. Play against AI or invite up to three friends, two players per team.')
  },
  onError: (reason) => {
    pendingRoom(false)
    if (reason === 'taken') {
      const job = seatJob(selfSeat)
      pickTeam = job.team
      pickRole = job.role
      paintPick()
    }
    if (reason === 'closed') {
      aiLevel = confirmedLevel
      paintLevel()
    }
    if (selfId && reason === 'busy') return
    if (roomStatus) roomStatus.textContent = reasonText[reason] ?? 'The room could not be opened.'
  },
  onClose: () => {
    if (selfId || soloPlay.disabled) showLobby('Room unavailable. Try again or play a single-player match.')
  },
})

game.bindNet((cmd, seq, action) => session.sendInput(cmd, seq, action))

invite.onclick = async () => {
  const link = new URL(location.pathname, location.origin)
  link.searchParams.set('room', roomCode)
  try {
    await navigator.clipboard.writeText(link.href)
    invite.textContent = 'Invite link copied'
  } catch {
    invite.textContent = 'Share code ' + roomCode
  }
}

soloPlay.onclick = () => {
  if (selfId || roomCode) return
  const level = document.querySelector<HTMLSelectElement>('#solo-level')!.value
  game.startSolo(takeLevel(level))
  if (roomChip) roomChip.textContent = 'Pause'
  setCollapsed(true)
}

roomCreate?.addEventListener('click', () => {
  if (roomStatus) roomStatus.textContent = 'Opening a room…'
  pendingRoom(true)
  session.create()
})

roomForm?.addEventListener('submit', (event) => {
  event.preventDefault()
  const code = roomCodeInput?.value ?? ''
  if (joinButton.disabled) return
  if (code.trim().length !== 4) {
    if (roomStatus) roomStatus.textContent = 'Enter a four-character code.'
    return
  }
  if (roomStatus) roomStatus.textContent = 'Joining…'
  pendingRoom(true)
  session.join(code)
})

roomLeave?.addEventListener('click', () => {
  session.leave()
})

roomStart?.addEventListener('click', () => {
  if (roomStatus) roomStatus.textContent = `Starting. Empty seats fly as ${levelName(aiLevel)} AI.`
  session.start()
  setCollapsed(true)
})

document.querySelectorAll<HTMLButtonElement>('#pick-level button').forEach((button) => {
  button.addEventListener('click', () => {
    if (levelLocked) return
    const next = takeLevel(button.dataset.level)
    aiLevel = next
    paintLevel()
    session.setLevel(next)
  })
})

document.querySelectorAll<HTMLButtonElement>('#pick-team button').forEach((button) => {
  button.addEventListener('click', () => {
    pickTeam = button.dataset.team === '1' ? 1 : 0
    paintPick()
    session.pick(pickTeam, pickRole)
  })
})

document.querySelectorAll<HTMLButtonElement>('#pick-role button').forEach((button) => {
  button.addEventListener('click', () => {
    pickRole = button.dataset.role === 'seeker' ? 'seeker' : 'field'
    paintPick()
    session.pick(pickTeam, pickRole)
  })
})

roomFly?.addEventListener('click', () => setCollapsed(true))
const trialsButton = document.querySelector<HTMLButtonElement>('#trials-open')!
trialsButton.hidden = !!tune
trialsButton.onclick = () => {
  if (!selfId && !roomCode && !tune) game.trials.menu()
}
function startDrill(name: Drill) {
  if (selfId || roomCode) return
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  game.train(name)
  if (!touchUi) {
    document.querySelector('#retry')!.textContent = 'Retry (B)'
    document.querySelector('#next')!.textContent = 'Next (N)'
  }
  lesson.hidden = false
  document.body.classList.add('training')
  if (roomChip) roomChip.textContent = 'Exit'
  setCollapsed(true)
}
for (const name of drillNames) {
  const button = document.createElement('button')
  button.textContent = name
  button.onclick = () => startDrill(name)
  document.querySelector('#drills')!.append(button)
}
function exitDrill() {
  lesson.hidden = true
  document.body.classList.remove('training')
  if (roomChip) roomChip.textContent = 'Room'
  game.leaveOnline()
  game.rematch()
  setCollapsed(false)
}
function retry() {
  if (game.practice) startDrill(game.practice.drill)
}
function next() {
  if (game.practice) startDrill(drillNames[(drillNames.indexOf(game.practice.drill) + 1) % drillNames.length])
}
document.querySelector('#retry')!.addEventListener('click', retry)
document.querySelector('#next')!.addEventListener('click', next)
window.addEventListener('keydown', (e) => {
  if (!game.practice || e.repeat) return
  if (e.code === 'KeyN') next()
  if (e.code === 'KeyB') retry()
  if (e.code === 'Escape') exitDrill()
})
const guideDialog = document.querySelector<HTMLDialogElement>('#play-guide')!
const backButton = document.querySelector<HTMLButtonElement>('#guide-back')!
const quitButton = document.querySelector<HTMLButtonElement>('#quit-solo')!
const controls = document.querySelector('#control-list')!
for (const [action, desktop, touch] of [
  ['Steer', 'Click and move the mouse, or use the arrows. A and D slide.', 'Drag the sky. Use the pad to slide and change height.'],
  ['Fly', 'W for thrust, Shift to boost, Space to climb, C to dive.', 'Hold Thrust or Boost to accelerate.'],
  ['Stop and turn', 'Hold S to hover. Z turns you around.', 'Hold Brake to hover. Tap 180° to turn.'],
  ['Find the ball', 'G toggles ball view. Your flight direction stays the same.', 'Tap Ball to follow it without steering.'],
  ['Pass and shoot', 'E passes. Hold F or left click, then release at the gold mark.', 'Tap Pass or hold Shoot and release at the gold mark.'],
  ['Defend', 'T tackles up close. Hold R near your rings. Q bats an incoming iron.', 'Tap Tackle up close, hold Defend near your rings, or Bat an incoming iron.'],
]) {
  const term = document.createElement('dt')
  const text = document.createElement('dd')
  term.textContent = action
  text.textContent = touchUi ? touch : desktop
  controls.append(term, text)
}
function openGuide() {
  if (guideDialog.open) return
  if (document.pointerLockElement) document.exitPointerLock()
  game.pauseSolo(true)
  backButton.textContent = game.solo ? 'Resume' : 'Back'
  quitButton.hidden = !game.solo
  guideDialog.returnValue = ''
  guideDialog.showModal()
}
document.querySelector('#show-guide')!.addEventListener('click', openGuide)
guideDialog.addEventListener('close', () => {
  game.pauseSolo(false)
  if (guideDialog.returnValue === 'quit' && game.solo) {
    game.leaveOnline()
    game.rematch()
    if (roomChip) roomChip.textContent = 'Room'
    setCollapsed(false)
  }
})
roomChip?.addEventListener('click', () => {
  if (game.practice) return exitDrill()
  if (game.solo) return openGuide()
  setCollapsed(false)
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden && game.solo && game.solo.phase !== 'over') openGuide()
})
window.addEventListener('keydown', e => {
  if (!game.solo || e.repeat || guideDialog.open || (e.code !== 'Escape' && e.code !== 'KeyP')) return
  e.preventDefault()
  openGuide()
})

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
  loadingError('Could not load the arena. Check your connection and retry.')
})
