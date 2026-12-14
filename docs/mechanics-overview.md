# Fenice mechanics

This note is original. Arcade flight (Crimson Skies, and Ace Combat on its arcade handling), NBA 2K's on-ball switch, and Quidditch Champions (Unbroken Studios, 2024, Steam app 2878600) are feel references only. Fenice is not affiliated with them and does not use their names, marks, or assets. The role and ball words below are the ones this project already uses.

Slice 1 is commit `eac72ce` on `main`: solo first-person flight, no ball, no match. `origin/graphics-pass-1` (`53ea8ba`, `8f5e025`) is not merged. It changes the broom mesh, the camera pose, and the ground. It does not change `src/game/flight.ts` or `src/game/input.ts`.

Patrick playtested on 14 Dec 2026 and called the desktop mechanics pretty terrible. He also said the first-person view still reads as reversed: the player is facing the back of the broom. Both of those are in the code. The mesh and the flight transforms are two different reversals, and the graphics branch fixes only one of them.

Numbers below are from `stepFlight` in `src/game/flight.ts` and from `Game.pose` in `src/game/Game.ts`, checked with Three.js 0.187 the same way the game builds the rig (`rotation.order = 'YXZ'`, then `camera.getWorldDirection` against `flightForward`). Flight steps are 16 ms unless a line says otherwise.

North is −Z. The north hoops sit at `z = -40` (`ARENA.hoopZ` in `src/game/arena.ts`). At yaw 0, `flightForward` is `(0, 0, -1)`, which is also the direction a Three.js camera looks.

## 1. Current teardown

### 1.1 Shaft, look, and velocity

Three directions are in play. They are not the same pair of signs on the two branches.

**Velocity** is `flightForward` (`src/game/flight.ts`). Positive pitch climbs. Positive yaw moves the horizontal direction toward +X:

```ts
x = sin(yaw) * cos(pitch)
y = sin(pitch)
z = -cos(yaw) * cos(pitch)
```

**Look** is the camera, a child of the rig. `Game.pose` sets:

```ts
rig.rotation.y = yaw
rig.rotation.x = -pitch
rig.rotation.z = -roll
```

With the camera's own rotation zeroed, that rig points the camera's −Z axis at `(-sin(yaw), -sin(pitch), -cos(yaw))`. Velocity points at `(sin(yaw), sin(pitch), -cos(yaw))`. The X and Y signs are backwards. Z matches. The assignment that lines the camera up with velocity is `rotation.y = -yaw` and `rotation.x = +pitch`. Measured at yaw 0.7 and pitch 0.4, that pair is 0.00° apart. The pair in `pose` is not.

| Pose | Angle between look and velocity |
| --- | --- |
| Yaw 0, pitch 0, camera level | 0° |
| Yaw 0.40 rad (23°), camera level | 46° |
| Yaw π/2, camera level | 180° |
| Pitch +0.40 rad, yaw 0, camera level | 46° (the view looks down while the broom climbs) |
| Pitch −0.40 rad, yaw 0, camera level | 46° (the view looks up while the broom dives) |

The main-branch camera also sits at local `(0, 0.58, 0.22)` with `rotation.x = -0.24` rad, a fixed look 13.8° below the rig. That bias alone is a 13.8° gap in level flight. With it included, a yaw of π/2 is 166° between look and velocity, not 180°.

Spawn yaw is 0.06 rad and spawn pitch is −0.045 rad, so the first frame is only a little off. The gap then grows at twice the yaw rate, because look and velocity diverge by `2 * yaw`. Full stick is `yawRate` 1.25 rad/s. One second of full right stick from spawn leaves yaw near 1.32 rad (76°) and a 143° gap between look and velocity. A 90° turn on the stick, which takes 1.26 s, leaves you looking opposite the way you are flying.

**Roll matches the wrong yaw.** `stepFlight` sets `targetRoll = clamp(-stickX * 0.45 - lookYaw * 8, -0.55, 0.55)` and the rig applies `rotation.z = -roll`. Full right stick (`stickX = 1`) produces `rotation.z = +0.45`. In that pose the rider's right side rises, which is a left bank, while velocity yaws right. The bank agrees with the reversed view and disagrees with the direction of travel. It never changes velocity. Max bank is ±0.55 rad (31°). `lookYaw` is a one-frame mouse delta, so a mouse turn banks for a single frame and then the target goes back to 0.

**The mesh on main faces the bristles into the look.** `createBroom` in `src/game/world/broom.ts` lays the shaft along Z (`rotation.x = π/2` on a Y-up cylinder). The thin end (radius 0.048) ends up at local z ≈ +0.76. The thick end and the bristle socket are at z ≈ −0.78 to −0.82, and the bristle direction is `(…, −1)`. The camera looks down −Z. Measured along that look:

| Point on main | In front of the camera |
| --- | --- |
| Bristle socket `(0, -0.24, -0.78)` | 1.17 m in front |
| Bristle root | 1.20 m in front |
| Trail emitter `tip` `(0, -0.2, -1.15)` in `pose` | 1.52 m in front |
| Thin end of the shaft | 0.33 m behind |

You are looking at the brush. The handle tip is behind your head. `Trails.spawn` then pushes embers along `-flightForward`. At the spawn yaw those embers start in front of the camera, at the bristles, and travel back toward the rider. The speed streaks in `src/game/fx/trails.ts` are parented to the camera at local z = −1.6 and further, so they draw "forward" along the look, which is the bristle end, and which stops matching velocity as soon as yaw leaves 0.

**The mesh on graphics-pass-1 is turned around. The rig is not.** `createBroom` there says the shaft tip points forward (−Z) and the bristles sit behind the rider (+Z). The gold tip is at `(0, -0.34, -0.98)`. Bristle roots start near z = +0.78 and the bristle direction's Z component is +1. The tie is at z = +0.72. Hands sit on the forward shaft (z = −0.48 and −0.78). `pose` moves the camera to `(x, 0.50, 0.06)` with `rotation.x = -0.20`, and moves the trail emitter to `(0, -0.32, 1.05)`.

| Point on graphics-pass-1 | In front of the camera |
| --- | --- |
| Gold tip | 1.19 m in front |
| Right hand | 0.69 m in front |
| Bristle root | 0.54 m behind |
| Trail emitter | 0.81 m behind |

That is a rider's view of a broom: tip ahead, brush behind, wake behind. `flight.ts` and the three rig assignments in `pose` are unchanged, so look versus velocity is still the table above. Flying straight at spawn, the graphics branch no longer shows you the back of the broom. The first real turn still swings the view the wrong way, and pitching up still aims the view down. The reversed feeling Patrick described survives that branch for that reason.

### 1.2 Flight model

`FLIGHT` in `src/game/flight.ts`:

| Constant | Value | What it does |
| --- | --- | --- |
| `minY`, `maxY` | 1.35 m, 58 m | Hard floor and ceiling |
| `boundX`, `boundZ` | 52 m, 74 m | Elliptical bowl |
| `cushion` | 0.9 | Speed shed starts at 90% of the bowl |
| `stallSpeed` | 12 m/s | Full lift at or above this |
| `maxSpeed` | 34 m/s | Cap with boost off |
| `boostMax` | 54 m/s | Cap while boost is active |
| `reverseMax` | 5 m/s | Reverse cap |
| `yawRate` | 1.25 rad/s | 72°/s, 180° in 2.51 s at full stick |
| `pitchRate` | 0.85 rad/s | 49°/s |
| `pitchLimit` | 1.02 rad | ±58° |
| `speedResponse` | 1.25 | Exponential rate. Time constant 0.80 s |
| `boostDrain`, `boostRegen` | 0.33 / s, 0.16 / s | Meter |
| `climbBleed`, `diveGain` | 8, 5 | m/s² scaled by the vertical component of forward |
| `sinkAccel` | 16 m/s² | Downward accel at zero lift |
| `groundFriction` | 0.55 | Floor speed decay rate |
| `stallHold` | 2.05 s | Time on the floor, slow, before reset |
| `resetSeconds` | 1.25 s | Soft reset duration |
| Spawn | `(−3.5, 8.2, 16)`, yaw 0.06, pitch −0.045, speed 26, throttle 0.72 | Already moving, nose slightly down |

`stepFlight` does this, in order:

1. `dt` is clamped to 50 ms. While `reset > 0`, position, attitude, and speed lerp toward that one spawn (`1 - exp(-3.4 dt)`) and the function returns. Input is ignored. Boost does not regen on this path.
2. A phone lever sets throttle with a fast damp (rate 10). Otherwise W/S add `throttleNudge * 0.62 * dt`.
3. Boost drains at 0.33/s while the button is held and `boost > 0.03`. Otherwise it regens at 0.16/s. Usable boost from a full meter is 2.94 s, and it stops with 0.03 left in the meter. Empty to full is 6.25 s.
4. Desired speed is `throttle * cap`, with cap 54 or 34. Speed damps toward it at rate 1.25. If S is held and there is no lever, speed also changes by `throttleNudge * 18 * dt`, down to −5.
5. Yaw and pitch integrate with no damping and no return to center. Roll damps toward the target at rate 6.
6. Climbing subtracts `forward.y * 8 * dt` from speed. Diving adds `-forward.y * 5 * dt`. Speed is then clamped to `[−5, cap]`.
7. Lift is `clamp(|speed| / 12, 0, 1)`. Sink accel is `(1 - lift)² * 16`. Vertical speed damps toward `-sink` at rate 2.4. Position moves by `forward * speed`, plus that vertical term on Y.
8. Below y = 1.35 the broom is pinned to the floor, `vy` is multiplied by 0.2, a nose-down pitch is flattened (`exp(-4 dt)`), and speed decays by `exp(-0.55 dt)`. Above y = 58 a nose-up pitch is flattened (`exp(-3 dt)`) and `vy` cannot stay positive.
9. Outside 90% of the bowl, if the horizontal velocity points outward, `speed -= outward * pressure * 0.8`. That term is not multiplied by `dt`. Past the ellipse, X and Z are scaled back onto it.
10. Stall accumulates only when `|speed| < 5.04` (that is `12 * 0.42`) and `y <= 1.65`. It decays at 0.65/s otherwise. At 2.05 s of stall, `reset` becomes 1.25 s.

There is no collision with hoops, posts, stands, or other bodies. The visual wall is an ellipse of 39 × 61 m, 3.2 m tall (`ARENA.wallRx`, `wallRz`, `wallH`). The flight bowl is 52 × 74 m. You fly through the stands, then hit an invisible ellipse that is larger than the stadium.

The six hoops are real geometry and nothing else. North, from `createHoops`: radius 2.85 at height 7.6, radius 2.45 at height 9.8, both on `z = -40`, and radius 2.15 at height 14.6 on `z = -41.2`. South mirrors Z. No code tests whether anything passes through.

### 1.3 What a few seconds actually do

Hands off from spawn: pitch −0.045 keeps a shallow dive. After 2 s, height is 5.9 m (from 8.2) and speed is 24.8 m/s. Desired speed at throttle 0.72 is `0.72 * 34 = 24.5`, so the spawn speed of 26 is already bleeding off. Level flight does hold height, but the spawn is not level, and a straight line does not stay fast for long. See the bowl, below.

| Input | Result |
| --- | --- |
| W from speed 0, throttle 0 | 10 m/s at 1.06 s, 20 m/s at 1.65 s, 30 m/s at 2.66 s |
| W for 2 s from spawn | Throttle reaches 1, speed 33 m/s. Pitch is unchanged, so the shallow dive continues |
| S for 1 s from spawn | Speed 26 → 5.3 m/s, throttle 0.72 → 0.10 |
| S for 2 s from a level 26 m/s | Speed −5 m/s. You fly backward, still looking along the nose |
| Phone lever to 1 for 0.5 s, from 26 m/s | Speed 29 m/s. The lever is quick and the speed damp is not |
| Phone lever held at 0 from spawn | Reset starts at 4.4 s, on the floor, speed ~0 |
| Full stick pitch | 58° in 1.20 s, then it stops at the limit |
| Boost, throttle 1, speed 34, away from the wall | 50 m/s at 1.26 s. It never settles at 54 before the bowl matters |
| Boost released at 54 m/s | The next step clamps speed to 34. The extra 20 m/s is deleted in one frame, because the final clamp uses the non-boost cap |
| Boost meter | 2.94 s of thrust, then 6.25 s to refill, and the refill pauses for the whole 1.25 s reset |

The acceleration and the braking are different machines. Getting to speed is an 0.8 s exponential on throttle, and W only moves throttle at 0.62 per second. S adds an extra −18 m/s² and can drive speed negative. Letting go of boost is neither of those: it is a hard clamp.

### 1.4 Desktop controls

`Input.frame` in `src/game/input.ts`:

| Input | Effect |
| --- | --- |
| Mouse X, pointer locked, or drag | `lookYaw += movementX * 0.00215` rad, added straight onto yaw. About 2920 px for a full turn. No cap, no sensitivity setting |
| Mouse Y | `lookPitch += -movementY * 0.0016`. Mouse up raises pitch (climb), about 638 px from level to the +58° stop. No invert option. Pitch is less sensitive than yaw |
| A / D, Left / Right | Yaw at ±1.25 rad/s |
| Up / Down | Pitch at ±0.85 rad/s |
| W / S | Throttle nudge ±1. S also brakes speed |
| Shift or Space | Boost. They are the same button |

Click on a fine pointer requests pointer lock. Escape releases it, which is the browser default, and the game never says so.

The hint in `index.html` reads "Click to look · WASD throttle · arrows steer · Shift boost". A and D do not touch the throttle. They yaw. Space boosts and the hint does not say so. Up and Down pitch; they do not yaw. Someone who follows the hint will press A to go faster and turn instead.

There is no separate brake, no strafe, and no way to change height except by pointing the nose. W does not pitch. The mouse and the arrow keys both write the same yaw and pitch, so they fight if you use both. Bank does not sustain under mouse look, because `lookYaw` is cleared every frame after it is copied into the command.

### 1.5 Phone controls

`main.ts` adds `touch-ui` when the pointer is coarse, hover is none, or the URL has `?touch`. Otherwise `#controls` stays `display: none` (`src/styles.css`).

The stick is 128 px, full deflection at 58 px, no deadzone. It is a floating origin: the first touch is zero, and `stickX = dx / 58`, `stickY = -dy / 58`. Up on the stick is nose up. It yaws and pitches at the same rates as the arrow keys.

The thrust lever is 46 × 132 px. It sets throttle from where the finger sits and leaves it there on release. The thumb starts drawn at 72%, matching spawn throttle, but `lever` stays `null` until the first touch, so the picture and the value only meet after you grab it. Leaving the lever at the bottom is the 4.4 s trip into the reset.

Boost is a 74 px button above the lever, so the thumb rests on the throttle and has to reach up for the burst. The cluster sits in a controls band that is 46% of the screen height. The crosshair is at 46% from the top of the full screen, which puts it on the edge of that band.

A drag on the canvas also steers. `onLookDown` starts a look pointer for any primary press that is not on the controls, and `onLookMove` adds the same mouse gains. On a phone that drag is added to the stick. There is no right-stick look, and there is no action button, because there is no ball yet.

### 1.6 Camera and speed feel

Base vertical FOV is 68°. On a 16:9 desktop that is about 100° horizontal. On a tall phone (9:19.5) it is about 35° horizontal. The same number is a wide arcade view on a monitor and a tunnel on a phone held upright.

`pose` aims the FOV at `68 + (boost ? 10 : min(3, |speed| / 18))`, damped at rate 4. At 34 m/s with boost off the kick is 1.9°. At a full boost it is +10°, so 78°. `prefers-reduced-motion` locks FOV at 68 and cuts bob and shake. Graphics-pass-1 raises the boost kick from +10 to +16 and does not otherwise change this formula. Bob is `sin(time * (1.4 + |speed| * 0.03)) * 0.018` m. Shake is a random offset up to `0.05 * scrape` meters, decaying at rate 3.5.

The camera is on the rig, so it banks and yaws with the broom. There is no lag, no look-ahead, and no separation between "where I look" and "where the nose points", except the fixed downward bias of −0.24 rad (−0.20 on the graphics branch) and the sign errors in section 1.1. The crosshair is not on the velocity vector.

Wind in `src/game/audio.ts` is a noise bed with gain `min(0.07, speed / 900)` plus a 0.015 sawtooth while boosting. At 34 m/s the wind gain is 0.038. It is quiet, and it does not mark the stall or the wall.

### 1.7 Collisions, stall, reset, boost

The floor pin is 1.35 m above the pitch plane. A dive that arrives at 30 m/s is stuck to that plane: `vy` becomes a fifth of the impact, the nose is flattened, and after 3 s you are still doing about 21 m/s along the ground if throttle is high. You do not bounce, and you do not catch a post, because there is no body collision.

The bowl is the collision that actually fires. From a run aimed out of the ellipse, at 60 fps: speed is still 32 m/s as the cushion starts (`e` just over 0.9), then 24, 15, 8.6, 4.8 across the next four frames-plus, about 0.13 s from 32 m/s to under 5. Head-on, the rest of the meter does not matter. A boost from the center at throttle 1 peaks near 51 m/s and is down around 0.6 m/s by 2.8 s, because the long-axis cushion is `0.9 * 74 = 67 m` from center and 50 m/s covers that in roughly 1.3 s. The short axis is `0.9 * 52 = 47 m`. The README describes a slide along a soft wall. The code does that only for a grazing angle, where `outward` is small. Aimed at the boundary, it deletes speed, and because the term is per step rather than per second, a higher frame rate sheds it faster.

Once speed is under 12 m/s, lift falls off and the broom sinks, up to 16 m/s² at a standstill. That sink is real in the air. The thing the HUD calls Stall is not. `#stall` fades in from `stall / 2.05` once that ratio passes 0.25, and `stall` only grows on the floor below 5.04 m/s. Falling from 20 m at zero speed takes about 1.6 s and does not start a reset until you have then sat on the floor for another 2.05 s. Speed 6 m/s with a little throttle never resets: you climb back out. The reset, when it comes, lerps you to the single spawn at `(−3.5, 8.2, 16)`, from anywhere in the bowl, over 1.25 s, and shows the "Rise" veil.

Boost raises the cap and the FOV. It does not shove. With the spawn throttle of 0.72 the boosted target is `0.72 * 54 = 39 m/s`, not 54, and the 0.8 s speed damp spends the first part of a 2.94 s meter getting there. Then the clamp, or the bowl, takes it away.

### 1.8 Why the desktop feels terrible

These are the faults that show up in the first minute, in the order a player hits them.

1. On main, the brush is 1.2 m in front of the eyes and the handle tip is behind the head. The view is the back of the broom before any input. Graphics-pass-1 turns the mesh around and leaves the next two faults in place.
2. Look and velocity use opposite signs on yaw and on pitch. A right turn looks left, banks left, and flies right. After one second of full stick the two headings are 143° apart. Pulling up climbs and aims the camera down. Mouse, stick, and keys all feed that same pair of signs.
3. The keyboard cannot fly the broom in a way the hint describes, and the rates are slow for an arcade sport. A 180° turn on A or D takes 2.51 s. W from a stop takes 2.66 s to reach 30 m/s. S can put you at −5 m/s, flying tail-first. Space and Shift are the same boost. There is no invert and no sensitivity. Mouse pitch and yaw use different gains (0.0016 and 0.00215).
4. Speed changes are mushy on the way up and a brick on the way off boost or into the bowl. The speed time constant is 0.80 s. Releasing boost clamps up to 20 m/s off in one frame (54 → 34). The bowl takes a 32 m/s outward run under 5 m/s in about 0.13 s, and a straight boost across the stadium ends that way inside the length of the meter. The stands do not stop you. The invisible ellipse does, and then you sink.
5. "Stall" is a teleport. You cannot depart and recover in the air. You sink, stick to a flat floor 1.35 m up, and after 2.05 s below 5.04 m/s you are lerped back to midfield, always the same spawn, input ignored, boost frozen. A phone lever left at zero does this in 4.4 s from the start. The sky is short on the other end: the ceiling is 58 m and it pushes a climbing nose back down, so a 30° climb from 12 m runs out of room in about 4 s.

Nothing here is a tuning pass away from a sport. The signs have to flip, the speed law has to be one law, and the reset has to stop being the only recovery. Passing and shooting on top of this camera would aim the ball along a look direction the broom does not follow.

### 1.9 What is not built

There is no quaffle, pass, shot, tackle, keeper, bludger, seeker, clock, score, AI, or network. `src/net/types.ts` is a sketch (`join`, an input with absolute yaw/pitch/throttle/boost, and a rider snapshot). `server/index.mjs` serves `dist/` and `GET /health`. The comment in both places says a later slice can attach a WebSocket upgrade to that same server. The README's Slice 2 line says to keep this flight model and add a ball. The target below replaces the flight model first. A ball aimed down this camera will teach the wrong game.

## 2. Target design

The sport is phone-first, first-person, online 2v2. Goal is 10. A snitch catch is 30 and ends the match. The clock is 8:00. Chaser, beater, keeper, and seeker all exist. In a 2v2 they are seats and swaps, not four humans on a side. Art stays original: phoenix, fire-gold, ember, sky indigo. The graphics-pass broom, with the tip on −Z and the bristles on +Z, is the view-model to keep. This design does not add crests, film marks, or a third-person camera.

Feel references, and only as feel: arcade flight in which the nose and the velocity stay within a few degrees, speed settles in a fraction of a second, and the bank shows the turn. NBA 2K, in which the controlled player on offense becomes the one with the ball, and a portrait tap switches the defender. Quidditch Champions, in which each role has one readable action on a shared flight chassis, passes lead the receiver, a bludger declares a target, and the snitch is a phase of the match rather than a second quaffle. Fenice stays first-person and 2v2. It does not copy that game's camera, moves, or UI.

One rule runs through every section: `flightForward` is the nose, the velocity, the camera −Z (apart from a small downward bias), and the direction a shot leaves. The rig that does that, measured, is:

```ts
rig.rotation.order = 'YXZ'
rig.rotation.y = -yaw
rig.rotation.x = pitch
rig.rotation.z = -roll   // roll > 0 means the right wing is down
```

`scripts/test-flight.ts` should grow a check that the angle between that rig's −Z and `flightForward` stays under 0.02 rad at yaw `{0, 0.7, π/2, π}` and pitch `{−0.4, 0, 0.4}`.

### 2.1 Flight feel

Keep the integrator in `stepFlight`. Replace the constants and the four behaviors that fight the player: the sign-agnostic rig, the 0.8 s speed damp, the boost clamp, the undamped bowl term, and the spawn teleport.

| Constant | Target | Notes |
| --- | --- | --- |
| Cruise / min / max | 28 / 16 / 36 m/s | Neutral throttle 0.55 sits on cruise |
| Boost add | +16 m/s, cap 52 | A shove on top of the cap, not a second sport |
| `reverseMax` | 0 | No tail-first flight |
| `speedResponse` | 6.5 | Time constant 0.15 s. About 0.35 s from a stop to cruise at full throttle. 95% of a step in 0.45 s |
| `boostResponse` | 8 | The surge arrives in about 0.2 s |
| Yaw rate | 2.4 rad/s at cruise | 137°/s. A 180° turn in 1.31 s |
| Yaw scale | 1.25 at 16 m/s down to 0.75 at 52 m/s | Slow is tighter, boost is wider. Linear in speed |
| Pitch rate | 1.8 rad/s | |
| Pitch limit | 0.95 rad (54°) | The last 0.15 rad is at half rate |
| Auto-level | rate 2.2 toward pitch 0 | Only when stick Y and mouse pitch are inside a 0.08 deadzone. Yaw does not recenter |
| Bank | up to 0.85 rad (49°), rate 8 | `targetRoll = clamp(stickX * 0.85, -0.85, 0.85)`, plus mouse yaw rate (rad/s, not a one-frame delta) times 0.12, same clamp. Positive roll drops the right wing on a right turn. Roll does not add extra yaw |
| Climb bleed / dive gain | 4 / 3 | At 30° and 28 m/s, vertical is about 14 m/s and bleed is about 2 m/s². A climb is a choice, not a stall timer |
| Rise | ±8 m/s | Added to vertical, on top of `sin(pitch) * speed`. Keepers change height without pointing at the sky. Costs `2.8 m/s² * |rise|` of speed |
| Floor / ceiling | 1.6 m / 46 m | The last 0.8 m is a spring of 18 m/s² back into the band. The ceiling does not multiply pitch by `exp(-3 dt)` |
| Stall | below 14 m/s for 0.35 s in the air | Nose moves toward pitch −0.35 at 0.9 rad/s, sink ramps to 10 m/s². Recovery is pointing down through 18 m/s. Auto-level resumes after that |
| Ground pop | under 8 m/s on the floor for 0.8 s | Pop to `y + 6` at the same x, z, and yaw, speed 22, pitch 0, 0.4 s veil. Never the midfield spawn |
| Boost drain / regen | 0.62 / s, then 0.20 / s | 1.6 s of boost. Regen starts 0.35 s after release. Cannot refire until the meter is at least 0.25 |
| Boost end | bleed 10 m/s² down to 36 | 52 → 36 takes 1.6 s. No one-frame clamp |
| Bowl | accel `outwardSpeed * pressure * 6` m/s², times `dt` | Plus a yaw toward the tangent at up to 2.5 rad/s. Hard clamp only at `e = 1.02`, and it removes the outward position, not the tangential speed. A grazing pass keeps about 90% of speed. A head-on 36 m/s run sheds over about 0.6 s and still has way on |
| Body | radius 0.6 m | Riders slide along each other. They do not overlap. Closing speed above 8 m/s bumps both by 8 m/s along the contact normal |
| Spawn | `(−3.5, 8.2, 16)` for free flight, pitch 0, yaw 0, speed 28, throttle 0.55 | Match spawns are in section 2.11 |

Brake is a held input, not S-as-reverse. While held, speed damps toward 18 m/s at rate 4, and the lateral grip rate drops from 7 to 1.8 so the broom slides through the turn instead of sticking to the new heading. Release restores grip at rate 7. That is the drift. It is the tool for a cut before a tackle, and it is not boost.

Throttle on a keyboard still exists, because desktop needs a speed key, but it is no longer the only way to go slow. W and S move throttle at 1.4 per second between 0.35 and 1. S, while throttle is already falling, also applies the brake accel until speed is 18. It does not go negative.

The phone does not get the free lever. Three detents — 18, 28, 36 m/s — spring back to 28 on release. A detent left at zero is how the current game deletes a run in 4.4 s.

### 2.2 Camera

| | Desktop | Phone, portrait |
| --- | --- | --- |
| Vertical FOV | 64° | 72° |
| Horizontal, roughly | ~96° on 16:9 | ~38° on 9:19.5, which is why phone FOV goes up, not down |
| Speed add | up to +6° as speed goes from 28 to 52 | same |
| Boost add | +7° | +7° |
| Reduced motion | locked to the base | locked to the base |

FOV damps at rate 5. The player can set the desktop base from 55° to 80° in the pause sheet. Phone base stays 72° so the shaft and the next hoop fit in a tall, narrow view.

Camera local position `(0, 0.42, 0.08)`, local `rotation.x = -0.06` rad (3.4°). That is the only planned gap between look and velocity in level flight, so the shaft sits in the lower third and the horizon sits just above the crosshair. The current −0.24 rad (13.8°) puts the horizon high and the brush, on main, in the middle of the picture.

Bob amplitude 0.010 m at `1.2 + speed * 0.02` Hz. Camera roll is `0.35 * rigRoll`, capped at 0.25 rad, so the view banks less than the broom. A lateral acceleration sways yaw by up to 0.04 rad, damped at rate 6. Hit shake is a single 0.04 m kick decaying at rate 6, not a random buzz every frame.

The crosshair sits on the camera forward. On the phone it is placed in the middle of the area the controls do not cover, not at 46% of a screen whose bottom half is chrome.

Trails emit from the bristle tie (local +Z, behind the rider) with world velocity `-flightForward`. Speed streaks stay on the camera along −Z. Both are lies until section 2.1's rig is in, and both are right once it is.

### 2.3 Desktop controls

Pointer lock on the first click, same as now. The pause sheet (Escape) has sensitivity, invert pitch, FOV, and mute. Default sensitivity is 0.0024 rad per pixel on both axes, range 0.0012 to 0.0045. Invert defaults off: mouse up raises pitch, the nose comes up, and the broom climbs. Look deltas are clamped to 0.35 rad per frame so a fling cannot spin a full turn in one packet.

| Input | Action |
| --- | --- |
| Mouse | Yaw and pitch |
| A / D, Left / Right | Yaw at the stick rate. Banks with the turn |
| W / S | Throttle up / down. S brakes toward 18 m/s and does not reverse |
| Up / Down | Pitch, same rate as the stick |
| Shift | Boost |
| Space | Brake / drift. Not boost |
| R / F | Rise / drop, the ±8 m/s |
| Left click | Shoot, once a ball exists. Hold to charge, release to let go |
| E or right click | Pass |
| Q | Context: tackle, bat, or keeper dive, from the seat you are in |

The hint text has to match this table. The current sentence does not match the current code, and it should not be copied forward.

Arrow keys and WASD agree: the horizontal pair yaws, the vertical pair is pitch on the arrows and speed on W/S. That split is deliberate. W is speed because the mouse already pitches, and putting pitch on W as well makes a laptop player fight the mouse. A and D stay on yaw so a player who never locks the pointer can still turn. The mouse and A/D add, they do not multiply, and each is capped by the yaw rate scale in section 2.1. Today the mouse is uncapped and the keys are a different, slower law.

### 2.4 Phone controls

Coarse pointer, or `?touch`. The canvas does not steer. `onLookDown` returns immediately when the pointer is coarse, so a drag on the sky is not a second stick fighting the first.

Left stick, lower left, 28 px above the safe area. Well 148 px, full deflection 72 px, deadzone 0.14 of full throw, then `sign * |v|^1.35`. X yaws, Y pitches, up is nose up. Floating origin, same idea as now, with a deadzone the current 58 px stick does not have.

Right cluster, lower right: a 76 px boost button where the thumb rests, not above the throttle. Above it, a three-stop speed rocker (18 / 28 / 36) that springs to 28. The 132 px lever that can be left at 0 goes away. A 64 px context button (pass, shoot, tackle, bat, or dive) appears only when that action can succeed. Shoot is hold and release on that button, charge time the same as desktop (0.12 s to 0.45 s).

Rise is the vertical axis of a small right stick beside the boost, ±8 m/s, deadzone 0.18. Its horizontal axis is unused. Four actions on one thumb is the failure mode to avoid, so the right stick does not also yaw.

The controls band is at most 34% of the screen height. Every target is at least 48 px. The crosshair sits in the open view above the band.

### 2.5 Quaffle

Radius 0.22 m. While carried it is parented to the rig at local `(0.18, -0.05, -0.62)`, in front of the chest and clear of the shaft. Carrier max speed drops by 2 m/s (36 → 34, boost cap 52 → 50). Dropping it on a hit or a failed contact leaves it loose with the carrier's velocity.

Pass. One target in 2v2: the other rider on your side. The pass is aimed at their position plus their velocity times 0.28 s. Exit speed is 32 m/s plus 0.35 times the carrier's speed, along that line. Past 40 m of travel the ball lobs: same speed, a 0.9 s arc, so a full-pitch pass is a read and not a laser. Catch if the ball's closest approach is inside 1.15 m, relative speed is under 22 m/s, and the catcher's nose is within 70° of the incoming direction. Otherwise it rebounds at 0.45 of the normal speed and stays loose. A completed pass moves the field seat, section 2.9.

Shoot. Hold from 0.12 s to 0.45 s, release on the camera forward. Speed `24 + 16 * charge` m/s. If a hoop center is within 6° of the aim and within 40 m, the direction moves 40% of the way to that center. It is an assist, not a lock. A goal is the ball center crossing the hoop plane inside `radius - 0.22`. The hoop radii already in `createHoops` stay: 2.85 and 2.45 on the low pair, 2.15 on the high hoop. A goal is 10 points for the side whose attacking direction that hoop faces. The other side's hoop is a goal for you. After the goal, section 2.11.

Loose ball and hits. The same catch test applies to a loose ball. Relative speed at or above 22 m/s does not catch: the rider takes a knock of `min(12, relativeSpeed * 0.4)` m/s along the ball's travel and their stick scale drops to 0.5 for 0.15 s. That is the heavy-ball hit. The quaffle does not home.

Tackle. A chaser inside 1.7 m of the carrier, in the rear 100° of the carrier's yaw, presses the context button. The window is 0.28 s. If the tackler's speed is at least the carrier's, the steal chance is 0.55; otherwise 0.30. Success transfers the ball and knocks 6 m/s off the old carrier. Failure bumps both apart at 6 m/s and locks that tackler out for 0.8 s. A head-on approach is never a steal. It is the body bump from section 2.1. You beat the carrier by getting to their bristles, which reads clearly in first person once the brush is actually behind them.

### 2.6 Keeper

2v2 does not spend a whole human on the hoops. The field seat becomes the keeper when the quaffle is in that side's defensive third and that rider is the closest friendly to their own hoop plane. Leaving the third, or losing that "closest" test, returns the seat to the previous job on a 0.18 s camera blend. Section 2.9 has the rest of the swap.

The save box is `x` from −16 to 16, within 8 m of the hoop plane (`z = ±40`), `y` from 4 to 18. Outside it, dive does nothing. When a shot is predicted to pass within 3 m of a friendly hoop in the next 0.6 s, the dive action lights. Pressing it grants 0.35 s at 20 m/s toward the predicted point, ignoring the normal speed cap for that burst only. A save connects if either glove, local `(±0.25, -0.05, -0.50)`, comes within 0.55 m of the ball during the burst. Under 16 m/s relative, the keeper catches. At or above that, the ball rebounds at 14 m/s away from the hoop plane. Cooldown 1.1 s. A bot keeper, if the seat is empty, parks at `(0, 10, hoopZ ± 5)` facing center and dives when the prediction enters 2.2 m.

### 2.7 Beater and the bludgers

Two bludgers, radius 0.28 m. Idle, they orbit the pitch center at radius 18 m, height 9 m, 10 m/s, opposite directions. They stay inside the flight bowl.

The bat swing is 0.20 s. The active window is 0.06 s to 0.16 s, a 70° arc in front of the nose, reach 1.5 m. A hit sets the bludger's speed to 38 m/s along the swing aim and tags a target: the rider under the aim, or, if the aim is within 12° of an enemy and that enemy is inside 45 m, that enemy. It turns at up to 1.6 rad/s for 2.2 s, then returns to the idle orbit. The striker cannot be hit by their own bludger for 0.4 s after contact.

A rider hit takes 16 m/s of knockback along the bludger's velocity, stick scale 0.35 for 0.45 s, and drops the quaffle loose if they had it. The beater does not receive the ball. Bludgers do not score. The telegraph is the tag: the targeted rider gets a 0.4 s warning flash on the HUD before the homing turn finishes, so a hit is something you failed to dodge, not a coin flip. That warning is the part worth taking from games that do this well. The projectile stays an original ember-iron ball, not a borrowed model.

### 2.8 Seeker and the snitch

The snitch is an ember mote, catch radius 0.12 m. It is not in the world for the first 60 s. After release it flies at 24 to 32 m/s, picks a new heading every 0.7 to 1.4 s, and may change heading by up to 1.3 rad per retarget. Height stays between 6 and 28 m. It stays inside the pitch ellipse (28 × 48) plus a 10 m margin. It prefers open air: if a rider is within 6 m it biases the next heading away from them.

Only the seeker seat can catch it. Overlap of 0.65 m has to hold for 0.10 s, and the seeker's speed has to be within 8 m/s of the mote. Catch is +30 and the match ends on that frame. No other score is added after it. Chasers are not backup seekers. In a 2v2 the special seat is the beater until 60 s and the seeker after that, with a 3 s banner at the change and the bat action replaced by the catch. Their broom does not change.

### 2.9 Possession swap

Four riders, two a side. Each side has a field seat and a special seat. Humans pick one of those before ready. An empty seat is a bot.

The special seat never swaps. Beater until 60 s, seeker after, one broom the whole match.

The field seat follows the quaffle the way an NBA 2K offense follows the ball.

- Your side gains the ball (catch, completed pass, successful tackle): you are moved onto the carrier. Blend 0.18 s. Velocity is the carrier's, not a teleport to a new spawn.
- You pass to your teammate: you become the teammate. That is the default. Pause has a player-lock option that keeps you on one broom and turns the pass into a pass only.
- Defense: you stay on your current broom. A portrait tap (two portraits, since there is one teammate) is the icon switch onto the other friendly rider. The keeper pull in section 2.6 is the automatic switch, and it only fires in your own third.
- You are not swapped onto the special seat, and the special is not swapped onto you.

The camera blend is a lerp of position and a shortest-arc lerp of yaw over 0.18 s. Pitch eases to the new rider's pitch. It does not cut, and it does not replay the old spawn lerp.

### 2.10 AI teammates

Bots build a `FlightCmd` and run the same `stepFlight` as a human. They do not have a second movement model. They decide at 10 Hz and hold the command between decisions so they telegraph.

- Field bot, carrying: if a friendly hoop is inside 28 m, the aim error to its center is under 12°, and no enemy is inside 3 m, shoot at charge 0.6. Else if the teammate is more than 8 m away and no enemy is inside 4 m of the teammate, pass. Else fly at the nearest friendly hoop at cruise, and offset the aim by 15° while an enemy is inside 6 m.
- Field bot, loose ball: fly at the ball and take the catch test. Do not body-block a human teammate who is closer.
- Field bot, defense: sit 2.5 m off the enemy carrier's tail. Tackle when the rear-arc window is open and the bot's speed is at least the carrier's.
- Field bot, support: when a teammate carries, fly to a point 6 m ahead and 4 m to the carrier's left, inside pass range.
- Beater bot: if a bludger is inside 12 m, close and swing once it is in the arc. Aim at the enemy carrier when that carrier is inside 40 m, otherwise the nearest enemy.
- Keeper bot: the park and dive in section 2.6.
- Seeker bot: pure pursuit. Boost when the mote is inside 14 m and the meter is at least 0.4. The mote does not slow down for a bot, and the bot does not get a speed the human seeker cannot have.

### 2.11 Match loop

Lobby: a 4-character join code, side, field or special, ready. Countdown 3 s once all four seats are ready or filled by bots.

Spawns, used after a goal as well. The side defending the south hoops (attacking toward −Z) spawns at `z = +18`, `x = ±4`, `y = 8`, yaw 0. The side defending the north hoops spawns at `z = -18`, `x = ±4`, `y = 8`, yaw π. With the rig in section 2, yaw π looks and flies toward +Z, back toward center. Free-flight spawn stays the single-player one and is not used in a match.

Clock 8:00, counting down. The quaffle starts loose at `(0, 8, 0)`.

Goal: +10, 1.1 s freeze. Riders ease back to their spawn lanes over that 1.1 s, boost meters unchanged, speed set to 28. The ball returns to center and stays uncatchable for 0.4 s after the freeze so the restart is not an instant second goal.

Snitch catch: +30, match over.

Clock expiry: higher score wins. A tie plays 45 s of extra time. The next goal or the next catch wins it. If that 45 s also ties, the match is a draw.

Online, the pause sheet does not stop the server. Offline against bots, Escape pauses. The end screen shows the score, who goaled, and whether the mote was caught, and offers a rematch in the same room.

### 2.12 Online authority

One Node process. `server/index.mjs` already serves the client and `/health`. The WebSocket upgrade attaches to that server. There is no second service.

The server ticks at 30 Hz and is the only writer of poses, the ball, the bludgers, the mote, the score, and the clock. Clients send commands.

Client to server, 30 Hz:

```ts
{ t: 'input', seq, stickX, stickY, lookYaw, lookPitch,
  throttle, boost, brake, rise, action }
```

`lookYaw` and `lookPitch` are the radians gathered since the previous send, clamped on the server to ±0.5 rad per packet. Stick and rise are clamped to −1..1. The current sketch in `src/net/types.ts` sends absolute yaw, pitch, and throttle. That becomes the command above when the socket is real, so a client cannot declare a position.

Server to clients, 30 Hz: tick, last processed `seq` per rider, each rider's pose (x, y, z, yaw, pitch, roll, speed, throttle, boost), ball, both bludgers, mote, score, clock, possession id, seat roles.

The local rider predicts with the same `stepFlight` on the frame the input is sampled. When a snapshot arrives, if the position error is under 0.40 m and the yaw error is under 0.15 rad, the client keeps the prediction. Past either threshold, it rewinds to the server pose and replays the inputs after the acknowledged seq. It does not nudge every tick. A nudge every tick is a second, mushier flight model, which is the thing section 2.1 is trying to remove.

Other riders interpolate across a 100 ms buffer. They are not extrapolated more than 80 ms.

The ball, tackles, saves, bludger hits, goals, and the catch are server-only. A local shot may draw a predicted ball for up to 80 ms and then snaps to the server ball. A steal the server rejects does not move the quaffle on anyone's screen after that snap.

A socket that is quiet for 8 s is replaced by a bot in that seat. A reconnect within 20 s takes the seat back and drops the bot. Join codes stay in memory on that one process. This note does not add a second region, a database, or a deploy step.

### 2.13 Order

The README asks Slice 2 to keep this flight model and add a ball. Aiming a ball down the current camera bakes the reversed rig into every later slice. The order that keeps each slice playable:

1. Flight and camera. The rig signs, the constants in section 2.1, desktop and phone inputs, stall pop, bowl acceleration, boost bleed. Still one rider. Extend `scripts/test-flight.ts` with the alignment check and with the new times: cruise held at pitch 0, boost bleed rather than a clamp, a head-on bowl run that still has speed after 0.3 s, no reverse, ground pop that does not return to the midfield spawn.
2. Quaffle, carry, pass, shoot, the six hoops, goal = 10. One human. This is the README's Slice 2, on the new flight model.
3. A second local rider, the body radius, tackles, ball hits, bludgers and the bat.
4. The mote, catch = 30, the 8:00 clock, the keeper dive, the match restarts.
5. Rooms, the authoritative socket, prediction, bots for empty seats.
6. 2v2 seats, the possession swap, the beater-to-seeker change at 60 s, and the AI commands in section 2.10.

Graphics-pass-1 can merge for its mesh direction and its ground work whenever its art is accepted. The flight fix does not depend on it, and that branch does not contain the flight fix. The tip-forward broom is the one the camera in section 2.2 is aimed at.
