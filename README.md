# AR try-on store

A browser app for a university research study: a sunglasses-and-hats try-on store that you use with hand gestures in front of a webcam. Sessions are reached only through the study's own links, and the session log goes back to the researcher's survey.

Researcher documentation (link parameters, log fields, survey setup) is kept privately by the research team, not in this repository.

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
