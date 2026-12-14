# Fenice

First-person broom flight over an open stadium. This is Slice 1: solo flight, no match ball yet. The sport is original. The palette is phoenix fire-gold, ember, and sky indigo.

## Run locally

Node 20 or newer.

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

`npm start` listens on `process.env.PORT` or 3000. `GET /health` returns `{ "ok": true, "service": "fenice" }`.

```bash
npm test
```

checks the flight model (altitude at cruise, sink below stall speed, ground and bowl limits, stall reset, boost).

## Fly

You start already moving, a few meters over the pitch, nose toward the north arch.

The broom needs airspeed. Level flight holds altitude. Climbing spends speed. Too slow, and you sink. Sit on the ground with almost no speed and the flight soft-resets to the start: a fade, then you are moving again. The bowl is a soft wall. Fly into it and you slide along it instead of leaving the stadium. The ground is the same kind of cushion.

| | Phone | Desktop |
| --- | --- | --- |
| Steer | Left stick. Up noses up. | Mouse (click the view to capture) or arrow keys |
| Throttle | Right thrust lever | W faster, S slower |
| Boost | Boost button | Shift or Space |

Boost spends the meter on the right and refills when you let go. It raises the speed cap and kicks the field of view. Wind is procedural and starts after the first tap or key. The Wind button mutes it.

Phones default to the medium graphics tier. Desktops start on high (bloom, a light ambient-occlusion pass, denser crowd and clouds). `?quality=low`, `medium`, or `high` forces a tier. If the frame time stays high, the high tier drops its heavy passes.

## Stack

- Vite and TypeScript for the client
- Three.js for the scene, materials, shadows, and the desktop post stack (tone mapping is ACES on every tier)
- A small Node `http` server in `server/index.mjs`. It only serves `dist/` and `/health`. Slice 6 can attach a WebSocket upgrade to that same server
- `vite-plugin-pwa` writes the manifest and a service worker that precaches the shell
- Cinzel (SIL Open Font License) for the wordmark

Geometry, cloth, crowd cards, particles, and wind are generated in the client. There are no downloaded models or audio files.

`src/game/flight.ts` is the flight model, separate from the renderer. `src/net/types.ts` is the message shape a later authoritative server can speak. New modes can sit beside free flight without replacing the stadium.

## Railway

One Node service. Do not set a custom install that skips dev-time packages: the client build tools are dependencies so `npm install` on the host can build.

| | |
| --- | --- |
| Build command | `npm run build` |
| Start command | `npm start` |
| Health check path | `/health` |
| Environment | `PORT` is set by Railway. No other variables and no secrets. |

`railway.toml` records the same build, start, and health check. Node 20+ (`engines` in `package.json`). The domain and DNS stay with you. This repo does not deploy itself.

## Slice 2

Keep this stadium and this flight model. Add a match ball the rider can carry and throw, and make the six hoops score when the ball passes through. A goal is worth 10. Still one player, still no network. After that: switching the followed rider, heavy balls that can strike you, an ember mote whose catch is worth 30 and ends the match, rooms with join codes, then two sides of two riders with an eight-minute cap.

## Graphics

Slice 1 on `main` is a flyable stadium. This branch pushes detail: the broom points the right way and is lit on its own layer, the ground uses a CC0 photo with rock and snow by slope, and the hills outside the bowl are taller. It still does not match a 2024 character-art game. The crowd mesh and idle sway are in the code now; roofs, hoops, and the grade are being tightened on this branch. Phone stays on the medium tier (no bloom, fewer trees).

## Licenses

See `licenses/`. Three.js, Vite, TypeScript, and vite-plugin-pwa are MIT or Apache-2.0 as shipped in their packages. Cinzel is SIL OFL 1.1. Game art and audio in this repo are original and generated at runtime.
