# Countless

**Money, without the counting.** Countless is a money-help app for people with dyscalculia and anyone who finds everyday numbers easier to understand through familiar things. It turns prices and budgets into things such as lunches, cups of chai, and rides.

Built for **TechX CogniCraft 2026**.

**Live app:** [Countless](https://realvalue-3afswvtj.manus.space/)

## Features

- Compare a price with familiar everyday items and see its effect on the weekly budget.
- Ask money questions in English or Malayalam, including splits, affordability, comparisons, and savings.
- Count change using Indian notes and coins.
- Check UPI payment amounts for extra or missing zeroes. The check compares the amount only; it does not verify the recipient.
- Scan bills and price tags from a camera or gallery. Countless reads labeled amounts, offers a choice when the total is uncertain, then asks you to confirm or correct it.
- Share a payment screenshot to the installed app on supported Android browsers.
- Use the weekly budget, purchase list, configurable familiar anchors, Malayalam interface, read-aloud, and offline app shell.
- Keep settings and purchases on the device. Countless does not save scanned photos.

## Tech stack and AI

Countless is a mobile-first Progressive Web App built with vanilla JavaScript, HTML, and CSS. Vite builds the frontend. Node.js and Express serve the app and its small, stateless AI API. The app has no database or login. Tests use Node's built-in test runner.

The current model selections are `gpt-6-luna` for Ask-question extraction and `gemini-3.8-flash` for bill, price-tag, and payment-screen image reading. Calls go from the server to a configured Manus AI-compatible endpoint; credentials stay on the server and are never placed in the frontend bundle. Configure an endpoint and key through environment variables to enable AI features locally.

When someone chooses Scan or asks an AI-backed question, the relevant image or question is sent for processing. Saved anchors, budget, and purchase history are not sent. Scanned images are not saved by Countless. The AI provider may have its own data-retention policy.

## Run locally

You need Node.js 22.9 or newer and the pnpm version pinned in `package.json`. On Windows PowerShell, create the local environment file with:

```powershell
Copy-Item .env.example .env
corepack enable
pnpm install --frozen-lockfile
pnpm dev
```

On macOS or Linux, replace the first command with `cp .env.example .env`. Open [http://localhost:3000](http://localhost:3000).

The app's non-AI tools run without AI credentials. To use Ask or photo scanning locally, put credentials in `.env` for one configured endpoint/key pair. `MANUS_API_URL` and `MANUS_API_KEY` are the standard variables. `BUILT_IN_FORGE_API_URL` and `BUILT_IN_FORGE_API_KEY` are supported platform aliases. `.env.example` contains variable names only. `.env` is ignored by Git; never commit it.

To check and build the project:

```sh
pnpm check
pnpm test
pnpm build
pnpm start
```

The development and production servers use port 3000 by default. Set `PORT` to choose another port.

## Publish to a new public GitHub repository

Create an empty public repository on GitHub, extract the source archive, open a terminal in the extracted folder, and replace `<your-account>` with your GitHub username or organization:

```sh
git init -b main
git add .
git commit -m "Initial Countless release"
git remote add origin https://github.com/<your-account>/countless.git
git push -u origin main
```

Review the files before pushing. Keep `.env` out of the repository; commit `.env.example` instead.

## Privacy and device support

Anchors, settings, budget, and purchases stay in the browser's local storage. The app has no account, database, analytics, or app tracking. Hosting services may still process standard request metadata. AI-backed actions disclose that they send the selected image or typed question for processing. Countless does not write photos or questions to browser storage, service-worker caches, app logs, or a database.

Camera access, photo selection, offline installation, speech voices, and Android share-target support vary by browser and device. UPI amount matching does not validate the recipient or the legitimacy of a payment.

## Project structure

- `frontend/domain.js`: validated money rules and local question parsing.
- `frontend/main.js`: six-tab interface and on-device state.
- `frontend/i18n.js`: English and Malayalam interface text.
- `frontend/extras.js`: photo scanning, caregiver links, and install/offline behavior.
- `frontend/styles.css` and `frontend/responsive.css`: interface styling and responsive layouts.
- `server/`: Express routes, AI calls, and development/production serving.
- `public/`: PWA manifest, icons, fonts, and route metadata.
- `scripts/build-sw.js`: offline service-worker generation.
- `tests/`: domain, HTTP, and user-interface tests.
