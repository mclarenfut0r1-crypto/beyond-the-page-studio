# Beyond the Page · Five Portrait Studies

An interactive portrait console by Steven Yu. Five hand-framed visual lenses turn a demo portrait or a live camera feed into code, dots, optical rings, toy bricks, or cobalt pixels. MediaPipe hand tracking and optional session calibration run entirely in the browser.

## Local development

```bash
pnpm install
pnpm dev:static
```

The static development server uses port 3000 by default.

## Checks

```bash
pnpm check
pnpm test
pnpm build:static
```

## GitHub Pages

The site is a static Vite application. GitHub Actions builds it with the repository base path and deploys `dist/public` to GitHub Pages. The workflow lives in `.github/workflows/pages.yml`.

This repository is an independent copy. The original Manus publication is not modified by changes here.

## Credits

Created by Steven Yu. Camera video and hand calibration stay on the visitor's device.
