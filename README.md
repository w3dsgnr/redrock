# RedRock

![RedRock — Liquidity for businesses](public/assets/redrock-og.png)

Site demo with a scroll-driven Three.js medallion, GSAP transitions and a local ALTCHA preview. The mineral inside the medallion is tinted in the crystal shader in `public/prism.js`.

## Local preview

Use Node.js 26 and npm in a clean shell with no Vercel or database variables.

```sh
npm ci --ignore-scripts --no-audit --no-fund
REDROCK_INTAKE_MODE=off REDROCK_PREVIEW_KEY="$(node -p 'require("node:crypto").randomBytes(32).toString("hex")')" npm start
```

Open http://127.0.0.1:4173/ in a browser. The server listens on loopback. Check that GET /api/inquiries returns `{"enabled":true,"mode":"preview"}`. Use fictional input only. The demo sends only the proof and a random request ID. Running npm start without the key in a clean shell enables local draft downloads instead.

## Handoff

Serve only `public/` as static assets. The API adapter and hosting configuration belong to the demo. The four legal pages are drafts pending verification. Review [the production checklist](PRODUCTION-CHECKLIST.md) before release and replace the demo domain in social metadata. No credentials are included. Database scripts are unnecessary for preview. The optional intake test suite requires PostgreSQL tools initdb, pg_ctl and psql.
