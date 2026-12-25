# MD3E App Finder

Discover feature-rich Android apps built with **Material You**, **Material 3**, and **Material 3 Expressive** across GitHub, GitLab, and F-Droid — with verified licenses, `minSdk` compatibility checks, side-by-side comparison, bookmarking, and Markdown export.

## Features

- **Home Screen AI Prompt Bar**: Describe what you want in plain English (for example, *"FOSS music player with Material 3 Expressive and Android 9+ support"*) to auto-fill filters via server-side Gemini (`@google/genai`), with an instant local parser fallback for static hosting.
- **Granular Filters**:
  - **Material Design Type**: Any Material, Material You (Monet / dynamic color), Material 3, or Material 3 Expressive.
  - **License Preference**: Strict FOSS only or include free zero-ads/zero-tracker non-FOSS apps.
  - **Minimum Android Version**: Choose any specific version from Android 5.0 (API 21) through Android 15 (API 35), or Any Android version.
  - **Must-Have Features**: Boost and verify specific capabilities like widgets, Shizuku support, offline mode, or direct APK downloads.
- **Live Repo Verification**: Parses real GitHub/GitLab metadata, latest releases, `build.gradle(.kts)` / `libs.versions.toml` / README API badges, and F-Droid API v1 listings.
- **Add from Repo**: Paste a public GitHub or GitLab link to inspect and rank a specific app directly into your current filtered list.
- **Priority Matcher**: Instant zero-quota weighted matcher (Prefer / Must weights, presets, and custom keywords) that highlights a Best Pick and runner-ups across your current or saved apps.
- **Compare, Save & Export**: Side-by-side mobile-friendly comparison for 2–4 apps, local bookmarks (`Saved`), search history, and downloadable/copyable Markdown reports.

## Local Development

### Prerequisites

- Node.js 24+ (recommended for Firebase 13) or 22+
- npm

### Setup

```bash
npm install
cp .env.example .env
npm run dev
```

The development server runs at `http://localhost:3000`.

### Optional Environment Variables

Both variables are optional. When omitted, search and repo ranking still work via public GitHub/F-Droid APIs and the home prompt bar offers local parsing.

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Enables server-side Gemini smart fill via `POST /api/ai-suggest`. |
| `GITHUB_TOKEN` | Raises GitHub REST API rate limits from 60 to 5,000 requests/hour on self-hosted Node deployments. |

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Starts the Express + Vite full-stack development server. |
| `npm run build` | Builds the production frontend bundle into `dist/`. |
| `npm run lint` | Type-checks the project with `tsc --noEmit`. |
| `npm start` | Starts the production Node server (`server.ts`). |

## Deploying to GitHub Pages

This repository includes `.github/workflows/deploy.yml` for automated GitHub Pages deployment:

1. Push this repository to GitHub with `main` as the default branch.
2. In your repository, go to **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **GitHub Actions**.
4. Every push to `main` (or manual run from the **Actions** tab) builds `dist/` with relative asset paths (`GITHUB_PAGES=true`) and publishes it to GitHub Pages.

> **Note on static hosting:** GitHub Pages serves the frontend without the Express server, so search, repo evaluation, and the home prompt bar automatically run directly in the browser using public GitHub/GitLab APIs and the local parser.
>
> **Google Sign-In sync on GitHub Pages:** To enable cross-device Firestore sync on your deployed site, add your GitHub Pages domain (e.g., `<username>.github.io`) under **Firebase Console → Authentication → Settings → Authorized domains**. Local storage works automatically even without signing in.

## Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## License

Licensed under the [MIT License](LICENSE).
