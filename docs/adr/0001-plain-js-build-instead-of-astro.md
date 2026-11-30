# Plain JavaScript build instead of Astro

The Editor shows each page exactly as it will be published, drawn in the browser from the Draft's files without a build. Astro can't render its pages in the browser, so the site is built by a small plain-JavaScript script whose render functions are the same code the Editor runs. The look stayed the same through the switch.

## Considered Options

- **Keep Astro, edit in forms with an approximate preview**: the preview drifts from the real pages over time.
- **Keep Astro, render the Draft on a Worker with server-side rendering**: depends on Astro's Cloudflare adapter and loading content at request time, so every Astro upgrade could break the preview.
- **Keep Astro, build a preview copy per change**: every change takes a minute or two to show.
- **Re-implement Astro's rendering in the browser** (what an earlier site's editor did with Eleventy): two renderers that must be held byte-identical by tests.
