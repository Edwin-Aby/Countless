# Countless

**Money, without the counting.** Countless helps people with dyscalculia and anyone who finds everyday numbers easier to understand through familiar things. It turns prices and budgets into comparisons such as lunches, cups of chai, and rides.

Built for **TechX CogniCraft 2026**.

**Live app (currently hosted on Manus):** [Countless](https://realvalue-3afswvtj.manus.space/). A Render deployment creates a separate URL after the service is set up.

## What Countless does

- Compare a price with familiar everyday items and see what it means for the weekly budget.
- Ask money questions in English or Malayalam about splitting, affordability, prices, comparisons, and savings.
- Count change with Indian notes and coins.
- Check a UPI amount for an extra or missing zero. This compares the amount only; it does not check who will receive the payment.
- Scan bills and price tags using the camera or gallery. When a bill has more than one plausible total, choose the right labeled amount.
- Share a payment screenshot to the installed app on supported Android browsers.
- Use a weekly purchase list, configurable anchors, Malayalam interface, read-aloud, and an offline app shell.
- Keep settings, budget, and purchases on the device. Countless does not save scanned photos.

## Technology and AI models

Countless is a mobile-first Progressive Web App built with vanilla JavaScript, HTML, and CSS. Vite builds the frontend. Node.js and Express serve the app and its stateless API. The project uses pnpm and Node's built-in test runner. It has no account or app database.

The server currently uses `gpt-6-luna` to extract Ask-question operands and `gemini-3.8-flash` to read bill, price-tag, and payment-screen images. Requests go from the server to a configured Manus-compatible AI endpoint. API credentials stay on the server and are never bundled into frontend code.

Ask interprets supported questions on the device first. Only a question it cannot interpret needs the AI API. A scan sends the selected image for reading. Countless does not send saved anchors, the weekly budget, or purchase history to the AI. AI services may have their own data-retention policies.

## Run Countless locally

You need Node.js 22.9 or newer and the pnpm version pinned in `package.json`. In Windows PowerShell:

```powershell
Copy-Item .env.example .env
corepack enable
pnpm install --frozen-lockfile
pnpm dev
```

On macOS or Linux, use `cp .env.example .env` instead of `Copy-Item`. Open [http://localhost:3000](http://localhost:3000).

The non-AI tools work without AI credentials. To use Ask fallback or photo scanning, add one endpoint/key pair to `.env`: `MANUS_API_URL` and `MANUS_API_KEY`, or the supported `BUILT_IN_FORGE_API_URL` and `BUILT_IN_FORGE_API_KEY` aliases. `.env.example` lists the variable names only. `.env` is ignored by Git; never commit credentials.

Run the checks and create a production build with:

```sh
pnpm check
pnpm test
pnpm build
pnpm start
```

`pnpm start` serves the production build. The server uses port 3000 by default and accepts a hosting platform's `PORT` environment variable.

## Deploy to Render

The repository includes `render.yaml` for a Docker-based Render web service. GitHub Pages cannot host Countless's Node/Express API. The Blueprint uses the existing `Dockerfile`, a root-page health check, and Render's Free compute plan as a demo default. Free web services sleep after 15 minutes without traffic and can take about a minute to wake. Choose a paid plan in Render if you need production availability; review Render's current [free-plan limits](https://render.com/docs/free) and billing rules first.

To enable deployment after tests pass:

1. Create a Render Blueprint from this repository and deploy the service described in `render.yaml`.
2. In the Render service settings, copy its deploy hook URL. Treat this URL like a password.
3. In GitHub, open **Settings → Secrets and variables → Actions**, create a repository secret named `RENDER_DEPLOY_HOOK_URL`, and paste the URL as its value.
4. The GitHub Actions workflow runs checks, tests, and a production build on pull requests and pushes to `main`. After a successful push to `main`, it calls the Render hook. If the secret is absent, CI reports that deployment was skipped.
5. To enable AI on Render, set one endpoint/key pair in the Render service's environment settings. Keep AI credentials in Render, not in the repository or the GitHub workflow.

The Blueprint turns off Render's own commit-triggered deploys so a deployment happens only after the GitHub Actions checks succeed. The current Manus live link above remains separate; Render provides a new URL when its service is created.

## Privacy and device support

Anchors, settings, budget, and purchases stay in browser storage. Countless has no login, analytics, or app database. The app does not store selected scan photos in browser storage or its service-worker cache. When an AI-backed action is used, the selected photo or question is sent to the configured AI service for processing. Hosting providers may process standard request metadata, and AI providers set their own retention policies.

Camera access, photo selection, offline installation, speech voices, and Android share-target support vary by browser and device. UPI amount matching does not verify the recipient or the legitimacy of a payment.

## Project structure

- `frontend/domain.js`: money rules, formatting, and local question parsing.
- `frontend/main.js`: tab interface and on-device app state.
- `frontend/i18n.js`: English and Malayalam interface text.
- `frontend/extras.js`: photo scanning, caregiver links, installation, and offline behavior.
- `frontend/speech-text.js` and `frontend/voice-options.js`: spoken results and voice selection.
- `frontend/styles.css` and `frontend/responsive.css`: interface and responsive styling.
- `server/`: Express routes, AI calls, and development/production serving.
- `public/`: PWA manifest, icons, fonts, and route metadata.
- `scripts/build-sw.js`: offline service-worker generation.
- `tests/`: domain, HTTP, and user-interface tests.

## Contributing and license

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, testing, and pull-request guidance. Countless is distributed under the [MIT License](LICENSE).
