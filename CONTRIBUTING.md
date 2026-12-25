# Contributing to MD3E App Finder

Thank you for your interest in improving **MD3E App Finder**.

## Getting Started

1. Fork the repository and create a branch from `main`:
   ```bash
   git checkout -b feat/your-change
   ```
2. Install dependencies and start the local server:
   ```bash
   npm install
   npm run dev
   ```
3. Before opening a pull request, run type-checking and a production build:
   ```bash
   npm run lint
   npm run build
   ```

## Guidelines

- **Keep changes focused**: Submit one clear fix or feature per pull request.
- **No secrets in code**: Never commit `.env` files, API keys, or tokens. Server-side environment variables belong in `.env.example` as empty placeholders.
- **Preserve dual-theme & mobile UX**: Ensure new UI controls support both light and dark modes (paired CSS tokens / `dark:*` classes), maintain WCAG AA contrast, and avoid horizontal overflow on narrow mobile screens (375px).
- **Respect zero-quota fallbacks**: Features should continue working cleanly on static GitHub Pages builds without requiring an Express server or paid API key.
- **TypeScript quality**: Keep types strict and ensure `npm run lint` passes with zero errors.

## Reporting Issues

When opening an issue, please include:
- Steps to reproduce the problem
- The category, filters, or repository URL used
- Whether you are running locally (`npm run dev`), self-hosted, or on GitHub Pages
- Any relevant browser console or terminal errors
