# Project Lunar — Aadarsh Mohanty Portfolio

An immersive, cinematic personal portfolio: a preserved Three.js prism hero that
scrolls away to reveal a persistent, procedurally generated lunar landscape, with
a real 3D planet for each chapter.

**Live site:** https://wbapp-lizj40gcxzyvh24h7yxkxv.apps.workbuddy.host/?sharecode=5MEAEJWCRK

## Chapters

| # | Section | Planet |
|---|---------|--------|
| 00 | Origin | prism hero |
| 01 | Profile | Saturn |
| 02 | Systems | Jupiter |
| 03 | Ventures | Mars |
| 04 | Creative | Earth |
| 05 | Human | Venus |
| 06 | Contact | Mercury |

## Repository layout

```
portfolio/            deployable static site (the app)
  index.html          single page, all content
  home.html           byte-identical copy of index.html (fresh CDN cache path)
  assets/css/         style.css — base styles + PROJECT LUNAR layer
  assets/js/
    app.js            chapter / navigation / history controller, boot orchestration
    insignia.js       original hero prism (untouched)
    lunar.js          persistent Three.js scene: terrain, lighting, shadow-lapse, quality
    planets.js        planet factory (tilt, spin, rings, atmosphere, Earth shells)
    debris.js         instanced pointer-driven lunar debris simulation
    builder.js        animated cursor construction system for [data-reveal] blocks
    quality.js        Auto / Low / Medium / High / Ultra graphics tiers
    vendor/           three.js r160 (vendored, no build step)
  assets/tex/         planet / lunar textures (2K and 1K variants)
  assets/img/         planet timeline miniatures + diagrams
archive/
  portfolio-v1/       first static portfolio
  portfolio-v2-pre-lunar/  checkpoint taken before Project Lunar began
qa/
  _qa.mjs             Chrome DevTools Protocol QA driver (screenshots + state dumps)
  plans/              QA plans used to verify chapters, mobile, reduced motion, fallback
```

## Run locally

ES modules and WebGL need HTTP, not `file://`:

```bash
cd portfolio
python -m http.server 8123 --bind 127.0.0.1
# open http://127.0.0.1:8123/index.html
```

## Notes

- No build step, no framework, no runtime dependencies beyond the vendored three.js.
- Graphics quality defaults to **Auto** (capability + live frame-rate based); manual
  overrides are stored in `localStorage` under `lunar.graphics.v1`.
- `prefers-reduced-motion` simplifies construction, disables debris and makes
  planet transitions instant.
- Without WebGL (or on context loss) the site switches to a static lunar fallback
  with planet artwork and keeps all content readable.
- External links still to confirm: LinkedIn URL and the Résumé PDF.
