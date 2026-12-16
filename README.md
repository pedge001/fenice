# Fenice

First-person broom flight over an open stadium, with a quaffle you can carry, pass, and shoot. Six hoops score 10 points each. A teammate flies with you. Passing them the quaffle switches you onto their broom. The sport is original. The palette is phoenix fire-gold, ember, and sky indigo.

## Run locally

Node 22 or newer. The room server loads the flight step from TypeScript.

```bash
npm install
npm run dev
```

Open the URL Vite prints (port 5173). `npm run dev` is the client only.

The Railway-shaped server serves the built client and a health check:

```bash
npm run build
npm start
```

`npm start` listens on `process.env.PORT` or 3000. `GET /health` returns `{ "ok": true, "service": "fenice" }`. The same process accepts a WebSocket at `/ws`.

```bash
npm test
```

checks the flight model, the boost meter (it drains only while boost is held, refills slowly while it is not, does nothing at empty until the meter passes a small floor), the quaffle rules (hoop crossing, shot charge, pass lob, catch, and the carry speed drop), the possession swap (the seat follows a catch, a missed pass does not switch, the camera blend is 0.18 s), the iron balls (orbit, bat window, knock, and the 16 m/s hit), the snitch (it flees, only the seeker catches it, the catch is 30, and a late catch ends regulation), room codes (create, join, a full room, and that a client cannot set its own position), the match (two teams, an 5-minute clock, goals at 10, iron-ball knockback, a snitch catch that ends it, and one AI teammate in an empty seat), empty-seat AI (a field seat passes and shoots, a seeker chases, easy misses more shots than hard, and an empty seat is filled by that seat's role), the teammate cue (on-screen ring, edge arrow, and a pass highlight only for the carrier's teammate), and off-screen ball chips (quaffle, snitch, and each iron ball, omitted when that ball is already on screen, and kept off the teammate cue).

## Fly

You start already moving over the pitch, nose toward the north arch. Releasing the controls settles you back to a cruise. The shaft tip points where you look. Bristles trail behind the camera.

A quick turnaround takes half a second. Steer horizontally to interrupt it. Hold A or slide left when you start to turn left. The turn preserves pitch and throttle. Hold the brake for a stationary pivot. The horizon stays level in a hover and steering becomes more precise at boost speed.

The crosshair points along the broom’s heading. Hold **S** or **Brake** to slow down and hover. Brake takes priority over thrust and boost. While hovering, turn to aim, slide sideways, climb or descend, and use your normal ball controls. Release the brake to accelerate along your new heading. Level takeoffs hold altitude. Climbing spends speed and diving builds it. Braking is strongest above normal thrust speed.

| | Phone | Desktop |
| --- | --- | --- |
| Look | Drag the view | Mouse (click the view to capture). Arrows yaw and pitch |
| Thrust | Thrust button | W |
| Quick turnaround | Tap 180° | Z |
| Brake / hover | Hold Brake | Hold S |
| Slide | Left pad, sideways | A and D |
| Altitude | Left pad, up and down | Space climbs, Ctrl or C descends |
| Boost | Boost button | Shift |
| Shoot | Shoot button, hold then release | Hold F, or hold the left mouse button while looking. Charge grows from 0.12 s to 0.45 s |
| Pass | Pass button. In solo flight you switch to the receiver. In matches you keep your seat. Hold the button and the marker shows who receives it | E, or right click. Hold either and the marker shows who receives it |
| Bat | Bat button | Q, or the Bat button. The swing is 0.20 s |
| Seeker | Seeker button. Stay with the snitch and match its speed | V, or the Seeker button. Solo catches end practice. Match catches earn 20 early and 30 in the final minute or extra time |

A marker sits on your teammate while they are on screen. Off screen, an arrow at the edge points toward them, in Ember or Indigo. Hold Pass while you have the quaffle and that marker highlights the flyer who would receive it.

`?tune=1` opens a flight tuner (world scale from 3× to 7×, speeds, accel, brake, boost, turn, bank, pitch, mouse sensitivity, invert Y, FOV, sway, stall, drag). World scale grows the stadium. The broom stays human-sized. Without that flag the built-in defaults are used, including a 5× stadium. Add `?touch=1` to force the on-screen controls.

Boost spends the meter on the right only while Shift or the Boost button is held, and refills slowly when you let go. At or below a small floor the button does nothing until the meter climbs past it again. In a room the server owns the meter. Cruise is 33.75 m/s. Boost raises the cap to 82.5 m/s and kicks the field of view. Wind is procedural and starts after the first tap or key. Sound mutes all effects.

Phones default to the medium graphics tier. Desktops start on high (bloom, a light ambient-occlusion pass, denser crowd and clouds). `?quality=low`, `medium`, or `high` forces a tier. If the frame time stays high, the high tier drops its heavy passes.

## Rooms

One Node process. Create a room on this machine, then join it from another window.

1. `npm run build` and `npm start`.
2. Open the site. **Create room**. A four-character code is on the card.
3. Pick Ember or Indigo, and Field or Seeker. Pick an AI level on the same card. **Normal** is the practice default. **Start match**. Empty seats are AI of that seat's role, including one AI teammate if your partner seat is open. The server flies them. The client only draws them.
4. Another window can **Join** with that code before the match starts and take a free seat.

The server decides who holds the four seats and where each flyer is. Your broom predicts with the same flight step and keeps that pose when the server agrees. If the gap is large, the view rewinds to the server pose and replays the commands the server has not acknowledged. Other flyers are drawn from the server poses. The teammate marker and the pass highlight read those poses and the server's carrier. The client does not decide who holds the quaffle. Off screen, a chip names each ball the server placed outside the view: Quaffle, Snitch, and each iron ball. A ball already on screen is left to the scene. The match — clock, score, quaffle, iron balls, and the snitch — is the server's. A client cannot declare a position or a score.

## Stack

- Vite and TypeScript for the client
- Three.js for the scene, materials, shadows, and the desktop post stack (tone mapping is ACES on every tier)
- A small Node `http` server in `server/index.mjs`. It serves `dist/`, `GET /health`, and the room WebSocket on `/ws`
- `vite-plugin-pwa` writes the manifest and a service worker that precaches the shell
- Cinzel (SIL Open Font License) for the wordmark

Geometry, cloth, crowd cards, particles, and wind are generated in the client. There are no downloaded models or audio files.

`src/game/flight.ts` is the flight model, separate from the renderer. The room server steps that same function. `src/net/types.ts` is the message shape. New modes can sit beside free flight without replacing the stadium.

## Railway

One Node service. Do not set a custom install that skips dev-time packages: the client build tools are dependencies so `npm install` on the host can build.

| | |
| --- | --- |
| Build command | `npm run build` |
| Start command | `npm start` |
| Health check path | `/health` |
| Environment | `PORT` is set by Railway. No other variables and no secrets. |

`railway.toml` records the same build, start, and health check. Node 20+ (`engines` in `package.json`). The domain and DNS stay with you. This repo does not deploy itself.

## Quaffle

The ball starts loose over midfield. Press G or tap Ball to track it independently of steering. The readout shows distance, height difference and turn angle. A facing rider can gather a slow loose ball at cruise within 1.65 m. Slow down for harder catches. Intended receivers can collect passes within 1.8 m. It rides in front of you, and your top speed drops by 2 m/s while you hold it. A shot leaves along the camera. If a hoop is within 6° and the assist range (200 m at the default 5× scale), the aim eases 40% of the way to the center. A pass leads your teammate. Aiming close to the diamond adjusts the target by up to 0.55 m. Their spawn sits ahead of you by a gap that grows with the stadium, and the pass aims at that spot. It leaves faster and, after the lob distance (200 m at 5×), lobs. When it reaches them they hold it, and the view eases onto their broom over a fraction of a second. Your inputs follow. Passing again switches you back. A shot, or a pass that misses, leaves you on the broom you have. Flying a carried quaffle through a ring counts the same as a shot. Each end has three rings. A goal is worth 10 points. In regulation 2v2 the conceding field rider immediately receives the ball. Everyone keeps flying and the clock continues. For the first second the handoff cannot score another carried goal at the same end. Releasing the ball ends that protection. In extra time the goal ends the match. Solo free flight returns the ball to midfield. World scale in `?tune=1` moves the assist range, the lob, and the teammate gap with the stadium.

The hoop posts and the quaffle are glTF meshes with CC0 PBR maps. See `ASSETS.md`.

## Iron balls

Two ember-iron balls orbit the pitch, opposite ways, at 10 m/s. Q or Bat swings. From 0.06 s to 0.16 s of that swing, a ball inside 1.5 m and inside a 70° arc in front of the nose is sent at 38 m/s along the aim. If that aim is within 12° of the other flyer and they are close enough, the ball turns toward them for 2.2 s and their view flashes Incoming. A ball whose path meets a flyer adds 16 m/s along its travel, dulls the stick for a moment, and drops a carried quaffle without handing it to the batter. The balls do not score. Orbit size follows the stadium scale. The balls themselves stay rider-sized.

## Seeker

The snitch is a small ember. It flies the pitch, between 6 and 28 meters up at 1×, and that band grows with the stadium. It jinks, and when a broom is within 6 m the next heading turns away. V, or the Seeker button, takes that seat in a solo flight. In a match, one seat on each side is the seeker for the whole match. Only the seeker can catch it. Stay within 0.65 m for a tenth of a second, with your speed within 8 m/s of the number under the score. A solo catch ends the flight. In matches each catch adds 20 early and 30 in the final minute or extra time. The field seat still plays the quaffle, and it cannot catch the snitch. The ember is loose at kickoff.

## Match

Two sides, Ember and Indigo, two seats each. Field plays the quaffle. Seeker chases the snitch for the whole match. Both seats can swing the bat. Only the seeker can catch the snitch. The clock is 5:00. A goal is 10. An iron ball still knocks a rider at 16 m/s and can drop the quaffle. An early catch awards 20 and the ember returns after 60 seconds or at 1:00 remaining, whichever comes first. In the final minute, a catch earns 30 and ends regulation. The higher score wins and an equalizer starts extra time. When the clock hits zero, the higher score wins. A tie plays 45 seconds; the next goal or catch takes it. If that also ties, the match is a draw.

Start one from a room. Pick Ember or Indigo, Field or Seeker, and an AI level, then press Start match. An empty seat is filled by an AI of that seat's role. The empty seat on your side is one AI teammate. Easy reacts more slowly and misses more shots. Normal is the practice default. Hard reacts faster, passes sooner, and boosts with more judgment. A seeker chases the snitch and tries to catch it. A field seat catches, passes when a teammate has the better shot, and shoots when the hoop is open. Both avoid iron balls and can swing the bat. On defense the field seat stays near the carrier and gets between that carrier and their hoop. Cruise is 33.75 m/s. Your broom may predict; the server owns the score and the AI.

## Training and match cues

From the room menu, choose Shoot, Pass, Tackle, Defend or Seek. Each drill starts with a countdown and uses local match physics. Retry with B, advance with N or exit with Escape. Touch players can use the lesson buttons. In free flight, Tackle and Defend are hidden.

- Shoot with F or the left mouse button. The dotted arc shows the central flight path. Quick shots stay flatter. Release at the gold notch (0.45 seconds) for maximum range. Aiming within the assist cone compensates for gravity according to charge and distance. Orange indicates overcharge and random spread. The server measures time in possession and permits one tick of release rounding.
- E passes to the moving teammate. The diamond shows the predicted meeting point. Read the possession line and watch for directional tackle and iron warnings.
- Tap T to tackle from close range. Recovery takes 1.4 seconds on contact or 2.2 seconds on a miss. Hold R near your own rings to narrow the scoring area. X dismisses a goal replay.
- After 15 seconds without possession, a three-second warning precedes a neutral restart at midfield. Completed passes to the scorer earn assists. Saves include opposing shots turned aside in the lane and edge goals denied by guarding. Catches count seeker captures.
## Playing against bots

| Difficulty | Field decisions | Open shot | Quick finish | Shot prediction |
| --- | --- | --- | --- | --- |
| Easy | Every 300 ms | 270 ms | 230 ms | 0.70 s |
| Normal | Every 200 ms | 360 ms | 290 ms | 1.45 s |
| Hard | Every 100 ms | 450 ms | 340 ms | 2.50 s |

Easy players favor the closest hoop. Normal and Hard weigh the turn, distance and defenders in each lane. Bots shorten their windup near goal or under pressure. They match speed before tackling, move into a shot's path and time their guard around its predicted crossing. Hard seekers pursue at Normal cadence until the final minute, then react twice as often.

Run `npm run balance` to compare 20 seeded matches per difficulty. The clock excludes stoppages. The separate defense trial sends the same 72 edge shots at each level to compare defenders independently of their opponents.

## Licenses

See `licenses/` and `ASSETS.md`. Three.js, Vite, TypeScript, and vite-plugin-pwa are MIT or Apache-2.0 as shipped in their packages. Cinzel is SIL OFL 1.1. The quaffle and hoop meshes are original. Their surface maps and the sunset panorama are Poly Haven CC0. The rest of the scene is generated in the client.

## Time trials

Open **Time trials** from the lobby. Meadow Run is a low, forgiving sprint. Spire Ascent requires lateral movement and a climb. Fly the six gold gates in order within 90 seconds. A dim ring previews the following gate. You can turn back through a missed gate, press B to retry or use Exit to return to the course menu. Use Shift or Boost for speed and release to replenish the meter. All modes use passive recharge.

Personal bests stay in browser storage per course. Choose a personal or course-record ghost to compare checkpoint times. A negative split means you are ahead. The ghost fades within two metres. Flight tuning disables trials.

**Share run** submits a public alias and control inputs. The Node server replays the controls at 30 Hz using standard physics, calculates fractional crossings and ranks the ten fastest runs on each course. Only the fastest tape is served for racing. Aliases are unauthenticated. Verification checks that the flight was possible and cannot distinguish human from automated input.

Run `npm run build` then `npm start` for the shared board. Vite alone supports local runs. The single-server board defaults to `trials.local` in the working directory. For Railway, mount a persistent volume at `/data` and set `FENICE_BOARD_FILE=/data/trials.local` to keep times across deploys. Keep this file outside the public assets. A multi-instance deployment needs shared storage.

Low passes bend the grass and leave a short wake. The broom and grip bank together. Reduced motion skips dynamic turf, rider animation and directional blur. Sustained slow frames lower internal resolution in three steps. The renderer restores a step after six seconds of headroom.
