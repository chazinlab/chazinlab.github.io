# The site and the Editor share one Worker on Cloudflare

Signing in with GitHub needs a server that holds a secret, which GitHub Pages can't provide, so the Editor needs a Cloudflare Worker. The site itself now lives on that Worker too, at the address in `lib/site-url.js`: Cloudflare serves the built pages directly, and only the Editor's addresses (`/edit`, `/api/`, `/auth/`) reach the Worker's code (`wrangler.jsonc`, `run_worker_first`). One deploy publishes both, so the Editor and the site it draws can never be out of step. Lab members also have one address to remember, with the Editor at `/edit/` on it.

The old address, chazinlab.github.io, stays on GitHub Pages only to send visitors on: every page there forwards at once to the same page at the new address (`scripts/build-forwarding.js`), so old links, bookmarks and search results keep working.

The Cloudflare account and the GitHub App used for signing in both belong to the lab, not to whoever set them up, so the site outlives any one member's time in the lab (README, "Handing the site over").

## Consequences

- The Editor knows a Publish is live from GitHub: the deploy job declares the environment `site`, so GitHub records each deploy of a commit with its status (`worker/repo.js` `siteDeployment`).
- The site and the Editor share an origin. A script written into content (Markdown may hold HTML) would run beside the Editor's sign-in. Only people who can already push to the repository can write content, so this lets no one do anything they couldn't do already.

## Considered Options

- **The site on GitHub Pages and the Editor on a Worker of its own** (what this decision replaced): the site kept the chazinlab.github.io address, but there were two addresses, two deploys, and a site that could be built from a different commit than the Editor drawing it.
- **A local-only Editor run from a computer with the code**: no server, but lab members who don't code couldn't use it.
- **An off-the-shelf git-based CMS**: generic forms instead of editing the pages in place.
