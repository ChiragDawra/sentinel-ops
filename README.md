# Sentinel Ops

Sentinel Ops watches a video feed for drones, tracks each one, and judges from
its flight path whether it is benign, suspicious or malicious. Everything runs
in the browser: footage never leaves the device.

Live: https://sentinel-ops-fawn.vercel.app

## What it does

1. **Detect.** A background model learns the empty scene (for recorded video,
   from the per-pixel median of frames sampled across the clip, so moving
   objects never get baked in). Each frame is compared with it, the
   foreground is cleaned up with a dilation, and connected regions are kept if
   their size and shape fit an airframe. A hovering drone is not absorbed into
   the background, because foreground pixels update 20 times slower than sky.
2. **Track.** One constant-velocity Kalman filter per object. Detections are
   matched to tracks with the Hungarian algorithm on Mahalanobis distance, and
   a track is only reported after it has been seen on several frames in a row,
   so a single noisy blob never becomes an object. Tracks coast through short
   gaps and keep their ID (`UAV-001`, `UAV-002`, …) when paths cross.
3. **Assess.** Each track is scored 0-100 from four factors, combined as
   independent evidence:
   - **Zone proximity:** inside the restricted zone you drew, or on a straight
     course that will enter it (with an arrival estimate). Passing alongside
     the zone or circling near it does not count as an approach.
   - **Behaviour:** hovering, circling (loitering) or repeated sharp direction
     changes (evasive flight).
   - **Speed** and **density** (several drones at once).
   Scores of 40+ are *suspicious*, 70+ *malicious*. Every score comes with
   plain-language reasons.
4. **Alert.** New objects, approaches, loitering, zone entries and scores over
   your alert threshold raise alerts, with a cooldown so a borderline object
   does not flood the log.

## Using it

Open the dashboard, go to **Video Intelligence**, and pick a source:

- **Upload video:** any MP4 or WebM the browser can play. A fixed camera works
  best; a cut or a big camera move makes the background re-learn.
- **Use camera:** a webcam or phone camera, analysed live.
- **Run demo:** a scripted 32-second scene with three drones. One flies past,
  one loiters over the city, one dives into the restricted zone. It runs
  through exactly the same pipeline as real footage.

**Draw zone** under the video lets you click out your own restricted area.
**Configuration** sets sensitivity, alert threshold, frames to confirm a track,
processing size, pop-ups and system notifications, and how long history is kept.

Alerts export as CSV, each analysis as a JSON incident report (History →
Report), and the analytics as JSON.

## Limits

- Motion detection needs a mostly still camera. It finds anything that moves
  against the background, so birds can be detected; the behaviour score, not
  the detector, separates them from drones.
- There is no trained classifier for airframe type, and distances and speeds
  are in frame units, not metres, because a single camera has no depth.
- History lives in this browser's local storage, not on a server.

## Development

```sh
npm install
npm run dev        # http://localhost:8080
npm test           # vitest: engine, end-to-end scenario, analytics, pages
npm run lint
npm run build
```

The pipeline is plain TypeScript in `src/engine/` with no DOM access, so the
same code is tested in Node. `src/engine/scenario.test.ts` renders the demo
scene frame by frame, runs the full pipeline over it, and checks that each
drone is tracked once and judged correctly.

| Path | What it is |
|---|---|
| `src/engine/detector.ts` | Background model and motion detector |
| `src/engine/kalman.ts`, `hungarian.ts`, `tracker.ts` | Multi-object tracker |
| `src/engine/threat.ts` | Zone geometry, motion features, threat scoring |
| `src/engine/pipeline.ts` | Detector + tracker + scoring + alerts for one source |
| `src/engine/synthetic.ts` | The demo scene |
| `src/runtime/runtime.ts` | Video, camera and demo sources and the frame loop |
| `src/store/sentinelStore.ts` | App state, saved settings, sessions and alerts |

Built with Vite, React, TypeScript, Tailwind and shadcn/ui.
