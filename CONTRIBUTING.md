# Contributing to Countless

Thank you for helping make everyday money easier to understand. Contributions of bug reports, fixes, tests, translations, accessibility improvements, and documentation are welcome.

## Before you start

For a small bug or documentation fix, use the normal fork-and-pull-request flow; you do not need to open an issue first. For a larger feature, model change, or change that affects privacy or deployment, open an issue first so the scope can be agreed before you spend time on it.

Please be respectful and welcoming. Do not post harassment, discriminatory content, or another person's private information.

## Set up the project

Countless uses Node.js 22.9 or newer and the pnpm version pinned in `package.json`.

```sh
git clone https://github.com/Edwin-Aby/Countless.git
cd Countless
corepack enable
pnpm install --frozen-lockfile
```

Start the development server with `pnpm dev`, then open [http://localhost:3000](http://localhost:3000). Most features work without AI credentials. If you are working on AI-backed features, copy `.env.example` to `.env` and use your own authorized endpoint and key. Never commit `.env`, keys, tokens, or real user photos.

## Run checks before a pull request

Run all three commands from the repository root:

```sh
pnpm check
pnpm test
pnpm build
```

`pnpm check` verifies JavaScript syntax. `pnpm test` runs the automated tests. `pnpm build` creates the production frontend and service worker. The GitHub Actions workflow runs the same checks for pull requests and pushes to `main`.

Add or update tests with behavior changes. Money calculations belong in the domain tests. Server and AI request behavior should use the existing test doubles rather than real credentials or live AI calls. UI changes should be covered by the relevant interface tests where practical.

## Keep the app accessible and trustworthy

Countless is designed for people with dyscalculia and anyone who prefers clear, familiar explanations. Keep these principles in mind:

- Be exact with money. Do not round an amount left upward or hide the rupee value when the feature requires it.
- Keep language simple, controls easy to find, and tap targets comfortable on a phone.
- Include both English and Malayalam text when adding or changing user-facing copy. Check `frontend/i18n.js` and confirm that controls have useful accessible names.
- Check keyboard use, screen-reader labels, narrow screens, and dark mode when changing the interface.
- Keep user settings and purchase history on the device. Do not add tracking or persist a scan photo.
- Never place API credentials in frontend files, tests, screenshots, issues, or logs. Keep deployment and AI secrets in the relevant hosting settings.
- When changing AI behavior, validate and constrain the response on the server. Do not send budgets or purchase history to the model. Add tests for invalid, incomplete, and unavailable AI responses.

## Code and documentation style

Follow the surrounding code. The project uses JavaScript ES modules, two-space indentation, semicolons, and double-quoted strings. Keep changes focused and avoid adding a dependency when the built-in platform can do the job.

Put money rules and local question parsing in `frontend/domain.js`. Keep interface state and rendering in `frontend/main.js`. Put translations in `frontend/i18n.js`. Express routes and model calls belong in `server/`. Update the README when setup, features, AI behavior, or deployment steps change.

## Open a pull request

1. Fork the repository and create a focused branch, such as `fix/week-rounding`, `feature/voice-option`, or `docs/hosting-guide`.
2. Make one coherent change and add tests or documentation where needed.
3. Run `pnpm check`, `pnpm test`, and `pnpm build`.
4. Open a pull request against `main`. Describe the user problem, the change, and how you tested it. Include screenshots for visible interface changes, and state whether English and Malayalam were checked.
5. Call out any privacy, accessibility, API, or deployment impact. Do not include secrets or personal data in the pull request.

Use a short commit message that describes the change. Keep generated `dist/`, `node_modules/`, logs, and local `.env` files out of commits.

## Report a security problem privately

Do not publish API keys, exploitable vulnerabilities, or private user data in a public issue. Use GitHub's private vulnerability reporting for the repository if it is enabled. Otherwise, contact the repository owner privately through GitHub and share only the details needed to investigate.

## License

Countless is licensed under the MIT License. By submitting a contribution, you confirm that you have the right to contribute it and agree that it may be distributed under the repository's MIT License.
