# Study 4 AR try-on

Browser app for the Study 4 experiment: a sunglasses-and-hats try-on store with a scripted partner, four gestures, three special effects, a five-minute timer, local highlight clips, and an event log handed back to the survey.

This repository is the **high-PSC baseline**. Every condition that runs responds immediately, at the gesture, and the same way every time. Low PSC (delay, location jitter, inconsistent mapping, and yoked replay) is config and a single hook, not behavior yet. See [Deferred](#deferred).

Product art is in `public/assets/products/`. Sources and licenses are in `docs/ASSET_SOURCES.md`. The store name, colors, catalog, gesture thresholds, timer lengths, prompts, and partner script are JSON files under `config/`. The app fetches them at startup, so a reload picks up edits in local development. A production build copies `config/` into the static output; replace those files and reload, or rebuild.

## Run locally

Requires Node 22+.

```bash
npm ci
cp config/local.example.json config/local.json
# set researcherKey in config/local.json, then:
npm run dev
```

Open `http://127.0.0.1:5173/`. The camera needs a secure page. `localhost` counts. Plain `http://` on any other host is blocked before the camera is requested.

```bash
npm test          # unit tests
npm run test:e2e  # browser tests; needs config/local.json
npm run build     # static site in dist/
npm run preview   # serve dist/
```

`config/local.json` is gitignored. The production bundle stores a SHA-256 hash of `researcherKey`, not the passphrase. See [Deploy to GitHub Pages](#deploy-to-github-pages).

## Screens

Screenshots in `docs/screenshots/` are from simulation mode (no camera):

| File | Screen |
| --- | --- |
| `01-consent.png` | Privacy reminder before the camera starts |
| `02-tutorial.png` | Gesture practice |
| `03-store-joint.png` | Store, joint condition, timer at 5:00 |
| `04-store-individual.png` | Same store with the partner and emoji hidden |
| `05-effect-spotlight.png` | Spotlight on a worn cap |
| `06-effect-lightshow.png` | Light show, lighting cycled to Neutral |
| `07-clips.png` | Highlight clips, including suggested moments |
| `08-end.png` | Completion screen when the survey return URL is absent |

## URL parameters

Participant link:

```text
https://xenia-huang.github.io/study4-ar-tryon/?pid={PID}&cond={CODE}&return={URL_ENCODED_HTTPS_RETURN}
```

| Param | Required | Role |
| --- | --- | --- |
| `pid` | Yes | Participant id, 1–64 characters, `[A-Za-z0-9_-]` |
| `cond` | Yes | Condition code below, case-insensitive |
| `return` | Yes in production | `https:` URL of the survey continuation. Existing query keys are kept. App keys overwrite collisions. |
| `rid` | No | Second id, echoed back unchanged |
| `key` | No | Researcher key. `debug=1` alone does nothing. |
| `sim` | No | `1` with a valid key: no camera, keyboard gestures, silhouette |
| `storeMs` | No | With a valid key, store length in ms (clamped 1s–300s). Ignored for participants. |
| `handoffMs` | No | With a valid key, delay before auto-redirect |
| `clipsMs` | No | With a valid key, highlight-phase length |
| `stableMs` | No | With a valid key, how long the face must stay visible at the camera check |
| `facecheck` | No | `skip` with a valid key brings back the old check (Continue opens after `webcamFallbackMs` without a face). For tests with a fake camera. |
| `hud` | No | `1` with a valid key shows FPS, face, hands, and tracking-lost % |

Unknown parameters are ignored. The return URL is not sent anywhere except the final redirect and, if the app is in an iframe, as the `postMessage` target origin.

Simulation keys (researcher only): `←` `→` swipe, `P` pinch, `U` left hand (sunglasses color), `I` right hand (hat color), `B` both hands, `S` pinch the stage, `M` mark a clip, `E` end the store, `1`–`4` emoji.

## Condition codes

Randomization stays in the survey. The app runs the code it is given.

| Code | Alias | What this build runs |
| --- | --- | --- |
| `JH` | `1` | Joint, scripted partner, high PSC |
| `JH-EN` | `JHEN` | Joint, same as `JH`, English only (text and tutorial video). Writes to its own Sheet. `JH` stays bilingual |
| `JL` | `2` | Joint, same script, low PSC, English only (text and tutorial video) |
| `IH` | `3` | Individual, high PSC |
| `IL` | `4` | Individual, **high PSC** (low PSC is deferred) |
| `WH` | — | Watch-only partner, emoji, cannot change the store, one-pinch effects, high PSC |
| `WL` | — | Watch-only, **high PSC** (low PSC is deferred) |
| `PA` | `A` | Individual, high PSC (pretest reference) |
| `PJSMOKE` | — | Joint scripted partner, high PSC, for a partner dry run |
| `PB` `PC` `PD` | `B` `C` `D` | Blocked. `status=blocked&reason=other` |

### One link for both solo groups (`solo.html`)

Post one link on CloudResearch Connect for the two solo groups:

`https://xenia-huang.github.io/study4-ar-tryon/solo.html?k=<access key>`

Connect adds the person's Connect ID as `participantId` (`connectid` and `workerId` also work). With no ID in the link, the page asks for it. The page asks the receiver (`soloEntryEndpoint` in `config/session.json`, `?action=assign`), which:

- refuses an ID that already has a row in the IH or IL Sheet (any status) or was already sent by this link ("You have already taken part");
- sends the same ID back to the same group if it returns within 10 minutes with no row yet (a reload or double click);
- otherwise picks the group with fewer people: completed (sent by this link and `status` complete) plus on the way (sent less than 60 minutes ago, not complete). A tie is random. A group stops at 100 completed; when both have 100 the page says the study is full;
- writes every answer to the Sheet "Study 4 單人入口分配紀錄". Deleting a row there undoes it.

Requests are handled one at a time under the script lock, so people arriving together cannot unbalance the groups. The page then opens `./?k=…&cond=IH|IL&participantId=<ID>`, and the study page fills in the Connect ID from `participantId`. The numbers live in `tools/sheets-receiver/Code.gs` (`ENTRY_*`).

`JL`, `IL`, and `WL` read `lowProfile` from `config/psc.json` (default `C`) and record it as `pscAssigned`. The applied profile is still `A`. The log sets `pscDeferred: true`. Do not use this build to compare high and low PSC.

## What participants do

1. Browser gate. Desktop Chrome or Edge, secure context, camera API present. Phones, tablets, Firefox, and Safari stop here with a return link. Chromium browsers that identify as Chrome are allowed.
2. Short privacy reminder, then camera permission. Video is requested without audio.
3. Webcam check. Continue stays off until a face is detected for 2 seconds (`webcamStableMs`). With no camera, a blocked camera, or no face within 1 minute (`webcamTimeoutMs`), the study stops and asks the person to go back to CloudResearch Connect and click Return. No face and a stopped partner each write one `blocked` row (`reason` `no_face` or `partner_blocked`). In a joint room the partner is told at once and stops too, so nobody waits for someone who cannot come.
4. Practice, same for every condition: swipe, pinch, one hand, both hands, with immediate feedback and no partner. Help appears at 90 seconds. At 150 seconds, **Continue anyway** is offered and `tutok` stays 0 if any step was missed.
5. A short interstitial, then the store. The countdown starts when the store is interactive. It cannot be skipped. Default length is 5 minutes (`storeDurationMs`).
6. Highlight clips, up to 60 seconds. Saving is optional and local.
7. Redirect back to `return` with `location.replace`.

A finished `pid` + `cond` in the same tab does not start the store again. The tab shows the completion screen instead.

The end page does not show the participant code; it is still written to the Sheet and pre-filled in the survey. Above Take survey it says how to get paid: submit the survey to get the completion code, then paste that code into CloudResearch.

## Gestures and effects

| Gesture | Store action | Special effect |
| --- | --- | --- |
| Swipe | Next or previous item on a rail | — |
| Pinch | Try on, or remove if that item is already worn | Window display on the second pinch within 1s, or on a pinch on the stage / Your look, when something is worn |
| One hand raised | Next color of the active worn item | Spotlight |
| Both hands raised | Next lighting preset | Light show |

Lighting order is Warm → Neutral → Cool → Bright. One sunglass and one hat can be worn together. A second item in the same category replaces the first.

The basic action happens on the first gesture. In joint conditions the special effect also fires when the participant and the partner do the same effect gesture within 1 second. In individual and watch-only conditions the participant does that gesture twice within 1 second. The second basic action is suppressed. `reactiveJoin` in `config/psc.json` is off; turn it on only from the debug page if a pretest needs the partner to answer an unmatched effect gesture.

## Event log

The log is the only research data the app keeps. It has no video, no images, and no per-frame landmarks. Tracking quality is one sample per second during the store.

Root fields follow spec version 1. This build also writes:

| Field | Meaning |
| --- | --- |
| `pscProfile` | Always `A` (the profile actually applied) |
| `pscAssigned` | Profile the condition would use once low PSC exists |
| `pscDeferred` | `true` when those differ |
| `pscImplementation` | `high-baseline` |
| `lowProfileConfigured` | `config/psc.json` `lowProfile` |
| `simulation` | Researcher simulation mode |
| `configuredDelayMs`, `configuredJitterPx`, `configuredConsistency` | Values the PSC hook received. Applied `delayMs` / jitter stay 0 and `consistent` stays true |

On each store `action` and `effect`: `intended`, `actual`, `delayMs`, `jitterX`, `jitterY`, `consistent`, `source` (`solo`, `joint`, or `two_step`).

`summary.trackingLostPct` is face loss during the store only, after a 200 ms grace, one decimal. Hand loss is `handLostMs` and is not the exclusion metric. The app does not exclude anyone; the survey does, at more than 30%.

### Back to the survey

These query parameters are always attached:

`pid`, `rid` (if provided), `cond`, `status` (`complete` | `incomplete` | `blocked`), `reason` (when not complete), `clips` (0–3 downloads), `tracklost`, `storems`, `tutok`, `events`, `gestures`, `effects`, `jointfx`, `log`.

`log` is a deflate + base64url slim JSON (tracking samples removed). If the full URL would be longer than 1800 characters, `log` is the literal `omit`. `clips` and `tracklost` are never dropped.

If the page is inside an iframe, it also `postMessage`s `{ type: "study4-complete", version: 1, ... }` to the return URL's origin, or to `*` if that origin cannot be parsed. The message `log` is the full JSON object.

A **Download session log (JSON)** button is always on the last screen. On `complete`, the file also downloads once. Name: `study4-{pid}-{cond}-{timestamp}.json`.

`status=blocked` reasons: `browser`, `mobile`, `insecure`, `camera`, `bad_cond`, `other`. Leaving before the store finishes sends `incomplete` and `abandoned`.

## Qualtrics

Use one survey link as both the entry and the return. On the first visit there is no `status`. On the way back, `status` is present and the questionnaire starts.

1. In Survey Flow, add embedded data captured from the URL: `pid`, `rid`, `cond`, `status`, `reason`, `clips`, `tracklost`, `storems`, `tutok`, `events`, `gestures`, `effects`, `jointfx`, `log`.
2. Randomizer sets `cond` to `JH`, `JL`, `IH`, or `IL`.
3. Branch: if `status` is empty, show the intro, then redirect to the app. If `status` is not empty, skip to the questionnaire.
4. App URL, with Qualtrics embedded-data pipes:

```text
https://<host>/<base>/?pid=${e://Field/ResponseID}&rid=${e://Field/ResponseID}&cond=${e://Field/cond}&return=${e://Field/appReturn}
```

Set `appReturn` to the same survey URL (URL-encoded). A JavaScript redirect on the intro page is more reliable than asking people to click.

5. Optional iframe. Listen for the completion message:

```javascript
window.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'study4-complete') return;
  // Write data.summary.clips, data.summary.tracklost, and the rest
  // into embedded fields with the question-level Qualtrics API.
});
```

`clips` is how many files were saved to the participant's computer (hypothesis H2b). `tracklost` above 30 excludes the session. The app does not compute brand love, willingness to pay, or the completion code. Those stay in the survey.

## Clips and privacy

- The mirror canvas is recorded in memory during the store only. Up to three 8-second marks. A fourth mark asks the participant to discard one.
- After the store, they can save a mark, or a suggested moment (first try-on, first effect, first stage look) if it is still in the buffer. Only a save counts.
- Files download through a normal browser download. Nothing is uploaded.
- A normal session, including the scripted partner, never opens the microphone. Video stays on this computer.
- A live test (`partner=live`) sends the webcam, and by default the microphone, only to the other browser. `audio=off` leaves the microphone off. That audio is not recorded or uploaded. PeerJS is used only so the two browsers can find each other. There is no TURN relay, so some school and office networks cannot connect.
- On handoff the buffers are dropped, object URLs are revoked, the camera track is stopped, and any IndexedDB database whose name starts with `study4` is deleted. Clips are not written to IndexedDB in this build.

Tracking uses MediaPipe Tasks Vision `FaceLandmarker` and `HandLandmarker` (`@mediapipe/tasks-vision` 1.3.0) with `runningMode: "VIDEO"`, one face, two hands, and facial transformation matrices. The WASM files in `public/models/wasm/` are the single-threaded build. They do not need `Cross-Origin-Opener-Policy` or `Cross-Origin-Embedder-Policy`, so GitHub Pages can host them. Inference stays on the device. Model requests are same-origin file fetches and do not include video.

The partner is labeled **Partner** (from `config/session.json`), not "another participant."

## Researcher page

`debug.html` without a matching `key` shows a refusal, or a key form if the parameter is missing. The page compares a SHA-256 of what was typed with the hash baked in at build time. A build with no passphrase refuses everyone.

With the key, the page can launch any runnable condition in simulation, edit the partner script for the next launch, load the tracking models without a camera, inspect the brand and catalog, and download the last log from this tab. PSC sliders are stored and appear in the log as configured values. They do not change the store yet. **Export donor timeline** writes a JSON file for a future profile D; importing a donor does not replay it.

## Deploy to GitHub Pages

The live site is a GitHub project site:

```text
https://xenia-huang.github.io/study4-ar-tryon/
```

Pages source is GitHub Actions. `.github/workflows/pages.yml` runs on every push to `main`: it builds `dist/` and deploys that folder with `actions/upload-pages-artifact` and `actions/deploy-pages`. Pull requests do not deploy. This repo does not turn Pages on by itself; the repository setting has to name GitHub Actions as the source.

The production Vite `base` is `/study4-ar-tryon/`. Scripts, CSS, `config/*.json`, and the MediaPipe `.task` and WASM files are requested under that prefix. `npm run dev` stays at the local server root so development URLs do not include the prefix.

Local check of the production paths:

```bash
npm run build
mkdir -p /tmp/pages-root/study4-ar-tryon
cp -R dist/. /tmp/pages-root/study4-ar-tryon/
python3 -m http.server -d /tmp/pages-root 8765
# then open http://127.0.0.1:8765/study4-ar-tryon/
```

### Researcher key on the deployed site

The passphrase is not committed. The workflow reads the GitHub Actions secret `RESEARCHER_KEY` only during the build. The published JavaScript contains the SHA-256 hex digest of that passphrase, which `debug.html` compares with a hash of the `key` query parameter. The plaintext is not in git and is not written into the site.

1. Choose a long random passphrase. A short one can be guessed offline from the public hash.
2. In the repository, Settings → Secrets and variables → Actions → New repository secret. Name: `RESEARCHER_KEY`. Value: the passphrase.
3. Push to `main`, or re-run **Deploy GitHub Pages**. Until the secret exists, the build still succeeds and `debug.html` stays locked.
4. Open `https://xenia-huang.github.io/study4-ar-tryon/debug.html?key=` plus the passphrase.

Locally, the same hash is taken from `config/local.json` (`researcherKey`) or from a `RESEARCHER_KEY` environment variable when you run `npm run build`. Do not commit `config/local.json`.

If a future MediaPipe upgrade ships only a threaded WASM build, GitHub Pages cannot set COOP/COEP. Use another static HTTPS host that can, and keep the app a static site.

MediaPipe Tasks Vision and the `.task` models are Apache-2.0, from the package and from `storage.googleapis.com/mediapipe-models` (face and hand landmarker float16 revision 1).

## Deferred

Not implemented, on purpose, so this baseline stays high PSC:

- Applying `responseDelayMs`, `locationJitterPx`, or `consistency`. The only place that should grow is `applyPsc` in `src/psc/pipeline.ts`. It already receives the assigned profile's numbers, a seeded random function, and the intended action. `runAfterPscDelay` already waits when `delayMs` is greater than 0. This build always returns delay 0, jitter 0, and `consistent: true`.
- Profiles B, C, and D as different experiences. Their numbers are in `config/psc.json`. `PB`, `PC`, and `PD` are refused so a pretest cannot silently run high PSC.
- Yoked replay. There is no packaged donor. Export/import on the debug page only stores a file.
- Joint sessions (JH, JL) open a live two-person room by default. A link without `room` gets a random room code; the first person sees a share link (pid + `-b`) with a Copy button, and a third person is told the room is full. Add `partner=scripted` to use the scripted partner instead. The confirm window for Spotlight, Window display, and Light show is `effectWindowMs` in `config/gestures.json` (1 second for both conditions and for a live pair).

Also not in this build: GLB try-on (PNG/WebP catalog paths are drawn; `.glb` falls back to the built-in art), clothing, and a real brand. The placeholder brand is whatever `config/brand.json` says.

## Layout

```text
index.html              participant app
debug.html              researcher page
config/                 brand, catalog, psc, gestures, session, prompts, script, copy
public/models/          face_landmarker.task, hand_landmarker.task, wasm/
src/session/session.ts  phase flow
src/psc/pipeline.ts     high-PSC hook
src/partner/adapters.ts scripted, watch-only, null, live stub
src/gestures/           hand-landmark recognizer
src/tracking/           MediaPipe wrapper and loss clock
src/clips/              in-memory recorder and the 3-clip book
```

## Video tutorial

`config/session.json` → `tutorialMode: "video"` (default) shows `public/assets/tutorial/gesture_tutorial.mp4` after the webcam check instead of the hands-on practice. Continue unlocks when the video ends; skipping ahead is blocked, replay is allowed. Events: `tutorial_start` (mode video), `tutorial_video_ended`, `tutorial_video_replay`, `tutorial_complete`. Set `tutorialMode: "practice"` to bring back the hands-on tutorial.

The video is filmed from sim mode by `tools/tutorial-video/film.mjs` (dev server on port 4173, then encode each scene folder with ffmpeg).

During the raise-one-hand-to-change-color scene, the page shows "Hold your hand up for 1 second / 手舉高停留 1 秒" over the video. The times are `tutorialHoldCue` in `config/session.json` (individual 13.6–21.7 s, joint 14.3–22.45 s); change them if a video is re-cut. The real hold for a one-hand raise is `max(raiseHoldMs, oneHandHoldMs)` = 450 ms, so 1 second leaves room.

## End experience and Back from the cart

End experience (結束體驗) in the store opens a confirmation (Cancel 取消 / Yes, end 確認結束). Cancel keeps the store running as it was. Yes goes to the cart, as before, and the partner is told at once.

After an early end the store is paused rather than closed: the cart shows Back to the store (返回商店) at the bottom left while at least 3 s of store time was left. Back reopens the store with the same look and the time that was left, and the cart keeps what was in it. Time on the cart does not count as store time (`storeMs`, tracking-loss %, clip and prompt times). The live room stays open while the cart is up and closes when the cart is done. A store that runs out of time opens the cart without Back.

New log events (not Sheet columns): `finish_confirm_open`, `finish_confirm`, `finish_cancel`, `cart_back`, `store_resume`, `partner_resumed`. The cart's `ms` adds up every visit to the cart.

## Store effects

Pinch an effect option to start it. Individual: one pinch starts it. Joint: both people pinch the same effect within `effectWindowMs` (2000 ms); either person can pinch first. Raising hands never starts an effect. Logged as `effect_attempt` (you first), `effect_partner_attempt` (partner first), `effect_partner_match`, `effect_triggered` with `source` `solo` or `joint`.
