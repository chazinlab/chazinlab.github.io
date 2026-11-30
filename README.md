# Chazin Lab website

The website of the Chazin Lab, Departments of Biochemistry and Chemistry, Vanderbilt University. It's a static site written in plain HTML, CSS and JavaScript: a small build script turns the content files into pages, with no framework ([docs/adr/0001](docs/adr/0001-plain-js-build-instead-of-astro.md) says why).

- **Lab members updating content:** see [HOW_TO_UPDATE.md](HOW_TO_UPDATE.md).
- **Vocabulary** (Theme, Project, Member, Role, Alumnus, Key paper, Featured paper, Editor, Draft, Publish): see [GLOSSARY.md](GLOSSARY.md).
- **Decisions and why:** [docs/adr/](docs/adr/).

## Developing

Requires Node 22.23 or later.

| Command | What it does |
|---|---|
| `npm install` | Install dependencies |
| `npm run dev` | Build the site and serve it at http://localhost:4321, rebuilding and reloading on every change |
| `npm run build` | Build the site into `dist/` |
| `npm run edit` | Try the Editor at http://localhost:8790/edit/ on a throwaway copy of the site (nothing reaches GitHub) |
| `npm run build:editor` | Build the Editor into `dist-editor/` |
| `npm run publications` | Refresh `data/publications.json` from PubMed |
| `npm test` | Run every test: the site (including a full build), the Editor's Worker, and the Editor in Chrome |
| `npm run test:site` | Run the site's tests only (what each deploy runs) |
| `npm run format` | Format the code with Prettier |
| `npm run format:check` | Check the formatting without changing files (also runs on every deploy) |

## How a page is made

`scripts/build.js` reads the content files and hands their text to `lib/content.js`, which checks every file and stops the build with a message naming the file and setting if one breaks a rule. `lib/render/site.js` then turns the content into pages: each page in `lib/render/pages.js` is a plain function that returns HTML, written with the `html` template tag from `lib/html.js`, which escapes every value. Pictures are resized by `scripts/build/images.js` (sharp), as `lib/pictures.js` sizes them.

Everything under `lib/` is pure (nothing from Node), so the Editor can draw the Draft in the browser with exactly the same code the build uses. The build and the Editor differ only in the `Assets` they hand to the pages: where pictures, fonts and icons are served from.

## Where things live

```
content/                  All editable content; the only folder editors touch
  site.yaml               Lab name, affiliation, and the PI's name as PubMed writes it
  themes/                 One file per research theme
  research/               One file per project (figures in research/figures/)
  people/current/         One file per current member (photos in current/photos/)
  people/alumni.yaml      Every former member, in one list
  people/roles.yaml       The roles a member can have, in People-page order
  pages/home.md           Mission, home figure, featured papers
  pages/contact.md        Address, email, directions, "Joining the lab"
data/publications.json    Generated from PubMed: don't edit by hand
lib/
  content.js              Where each kind of content lives, what it must contain, and the one reader of it
  front-matter.js         The settings between the --- lines of a Markdown file
  markdown.js             Markdown to HTML, the way Astro wrote it
  html.js                 The html`` template tag every page is written with
  editor-errors.js        The codes the Editor's Worker and its page answer each other with
  pictures.js             How each kind of picture is sized
  *-model.js              The rules: ordering people, assembling research, citing publications (with tests)
  render/                 The pages (pages.js), their pieces (components.js), the frame (layout.js), the whole site (site.js)
styles/                   One stylesheet per piece and page; global.css holds the design tokens
edit/                     The Editor in the browser: the page drawn from the Draft, the panels, the Draft itself
worker/                   The Editor's Cloudflare Worker: sign-in, and the Draft, Publish and Undo on GitHub
browser/                  JavaScript that runs on the pages (the publication search)
assets/                   Logos and fonts
public/                   Site icons, the link-preview image and robots.txt, published as they are
scripts/                  The build, the local server and the PubMed fetcher
test/                     Tests of the built site
docs/adr/                 Decisions worth knowing the reasons for
```

## The Editor

Lab members change the site in the Editor: the site's own pages, drawn from the Draft, where clicking a member, a project, the mission or the contact details opens what can be changed about it. Every change is kept in the Draft (the `draft` branch) as it is made, and Publish puts the whole Draft on the site in one commit, as the person who pressed it. Anyone signed in to GitHub with push access to this repository can use it.

It runs on a Cloudflare Worker of its own (`worker/`, `wrangler.jsonc`), while the site stays on GitHub Pages ([docs/adr/0002](docs/adr/0002-editor-on-its-own-worker.md)). `.github/workflows/deploy-editor.yml` deploys it whenever the Editor or the code it shares with the site changes.

### Setting it up (once)

1. **Cloudflare.** Create a Cloudflare account for the lab, with a shared lab email so it stays with the lab. Under *My Profile → API Tokens*, create a token from the *Edit Cloudflare Workers* template. Note the account ID (on the account's home page) and the token.
2. **Deploy the Worker once** to learn its address: add the repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (*Settings → Secrets and variables → Actions*), then run *Deploy Editor* from the Actions tab. The Worker is at `https://chazin-lab-editor.<your-subdomain>.workers.dev`; until step 4 it says it is not set up.
3. **The GitHub App.** In the `chazinlab` organization: *Settings → Developer settings → GitHub Apps → New GitHub App*.
   - Name: *Chazin Lab Editor*. Homepage URL: the Worker's address.
   - Callback URL: `https://chazin-lab-editor.<your-subdomain>.workers.dev/auth/callback`. Leave *Expire user authorization tokens* on.
   - Webhook: off.
   - Permissions: *Repository → Contents: Read and write*, and *Repository → Deployments: Read-only* (so the Editor can tell when a Publish is live). Nothing else.
   - *Where can this GitHub App be installed?*: *Any account*. Otherwise GitHub signs in only the organization's owners.
   - Create it, then *Generate a new client secret*, and install the app on `chazinlab/chazinlab.github.io` only.
4. **Hand the Worker its sign-in:** add the repository secrets `EDITOR_GITHUB_CLIENT_ID` (the app's *Client ID*), `EDITOR_GITHUB_CLIENT_SECRET`, and `EDITOR_SESSION_KEY` (a long random string: `openssl rand -base64 48`), then run *Deploy Editor* again.
5. **Who can edit:** anyone with *Write* access to this repository (*Settings → Collaborators and teams*). Send them the Worker's address.

To try the Editor without any of this, run `npm run edit`: it edits a throwaway copy of the site through a stand-in for GitHub.
