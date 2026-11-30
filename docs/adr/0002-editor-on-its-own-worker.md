# The Editor runs on its own Worker; the site stays on GitHub Pages

Signing in with GitHub needs a server that holds a secret, which GitHub Pages can't provide. The public site stays on GitHub Pages at chazinlab.github.io, and only the Editor runs on a Cloudflare Worker at its own address. The Cloudflare account and the GitHub App used for signing in both belong to the lab (the `chazinlab` organization), not to whoever set them up, so the Editor outlives any one member's time in the lab.

## Considered Options

- **Move the whole site to Cloudflare** (as an earlier site's editor did): the Editor could sit at `/edit` on the same address, but the site would lose its chazinlab.github.io address.
- **A local-only Editor run from a computer with the code**: no server, but lab members who don't code couldn't use it.
- **An off-the-shelf git-based CMS**: generic forms instead of editing the pages in place.
