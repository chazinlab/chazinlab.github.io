# Chazin Lab website

The website of the Chazin Lab, Departments of Biochemistry and Chemistry, Vanderbilt University, at **https://chazin-lab.chazinlab.workers.dev** (the Editor is at [/edit/](https://chazin-lab.chazinlab.workers.dev/edit/)). It's a static site written in plain HTML, CSS and JavaScript: a small build script turns the content files into pages, with no framework ([docs/adr/0001](docs/adr/0001-plain-js-build-instead-of-astro.md) says why).

- **Lab members updating content:** see [HOW_TO_UPDATE.md](HOW_TO_UPDATE.md).
- **Taking over the site:** see [Handing the site over](#handing-the-site-over).
- **Vocabulary** (Theme, Project, Gallery, Member, Role, Alumnus, Key paper, Featured paper, Editor, Draft, Publish): see [GLOSSARY.md](GLOSSARY.md).
- **Decisions and why:** [docs/adr/](docs/adr/).

## Developing

Requires Node 22.23.4 or later.

| Command | What it does |
|---|---|
| `npm install` | Install dependencies |
| `npm run dev` | Build the site and serve it at http://localhost:4321, rebuilding and reloading on every change |
| `npm run build` | Build the site into `dist/`, and the Editor into `dist/edit/`: everything Cloudflare serves |
| `npm run edit` | Try the site and the Editor at http://localhost:8790/edit/, served as Cloudflare serves them, on a throwaway copy of the site (nothing reaches GitHub) |
| `npm run publications` | Refresh `data/publications.json` from PubMed |
| `npm test` | Run every test: the site (including a full build), the Editor's Worker, and the Editor in Chrome |
| `npm run test:site` | Run the site's tests only (what each deploy runs) |
| `npm run format` | Format the code with Prettier |
| `npm run format:check` | Check the formatting without changing files (also runs on every push, in the Test workflow) |

Tests never assert on the real `content/`: lab members change it with every Publish, and a test that expected it to stay as it was would stop their deploy. Tests that need to know what is on the site use the fixture site in `test/fixtures/site/` (built into a throwaway copy by `test/fixture-site.js`), whose content only a change to the tests changes. `test/live-content.test.js` checks the real content, but only that it is content the build accepts.

## How a page is made

`scripts/build.js` reads the content files and hands their text to `lib/content.js`, which checks every file and stops the build with a message naming the file and setting if one breaks a rule. `lib/render/site.js` then turns the content into pages: each page in `lib/render/pages.js` is a plain function that returns HTML, written with the `html` template tag from `lib/html.js`, which escapes every value. Pictures are resized by `scripts/build/images.js` (sharp), as `lib/pictures.js` sizes them. The same build then bundles the Editor (`edit/app.js`) with the stylesheets it just made and the addresses of the files it published, so the Editor asks for the site's own fonts, logos and icons.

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
  pages/home.md           Mission, the gallery's slides, featured papers
  pages/contact.md        Address, email, directions, "Joining the lab"
data/publications.json    Generated from PubMed: don't edit by hand
lib/
  content.js              Where each kind of content lives, what it must contain, and the one reader of it
  site-url.js             The site's own address: the one place it is written
  front-matter.js         The settings between the --- lines of a Markdown file
  markdown.js             Markdown to HTML, the way Astro wrote it
  html.js                 The html`` template tag every page is written with
  editor-errors.js        The codes the Editor's Worker and its page answer each other with
  pictures.js             How each kind of picture is sized
  *-model.js              The rules: ordering people, assembling research, citing publications (with tests)
  render/                 The pages (pages.js), their pieces (components.js), the frame (layout.js), the whole site (site.js)
styles/                   One stylesheet per piece and page; global.css holds the design tokens
edit/                     The Editor in the browser: the page drawn from the Draft, the panels, the Draft itself
worker/                   The Worker's code, which only the Editor's addresses reach: sign-in, and the Draft, Publish and Undo on GitHub
browser/                  JavaScript that runs on the pages (the publication search)
assets/                   Logos and fonts
public/                   Site icons and the link-preview image, published as they are; _headers, the security headers and
                          caching rules Cloudflare sends with the site's own pages and files
scripts/                  The build (the site and the Editor), the forwarding pages for the old address, the local servers
                          and the PubMed fetcher
test/                     Tests of the built site, the forwarding pages, the Editor's Worker, and the Editor in Chrome
wrangler.jsonc            The Worker: what Cloudflare serves, and which addresses run its code
docs/adr/                 Decisions worth knowing the reasons for
docs/editing-files-on-github.md  Changing content without the Editor
```

## Hosting

The site and the Editor are one Cloudflare Worker, `chazin-lab`, at the address in `lib/site-url.js` ([docs/adr/0002](docs/adr/0002-site-and-editor-on-one-worker.md)). Cloudflare serves the built site (`dist/`) as it is; only the Editor's addresses (`/edit`, `/api/`, `/auth/`) run the Worker's code (`worker/`, `wrangler.jsonc`).

`.github/workflows/deploy.yml` (*Deploy*) runs on every push to `main` (each Publish from the Editor is one), after the monthly publication refresh, and on demand from the Actions tab. It runs the site's tests, builds the site and the Editor, and deploys the Worker. Then it publishes the old address, chazinlab.github.io, on GitHub Pages: a page for each page of the site that sends visitors on to the same page at the new address (`scripts/build-forwarding.js`).

If a deploy fails, the site keeps its last good version. The Actions tab shows which step failed and why.

### Rolling back

Pick by what is wrong:

- **A Publish from the Editor made the content wrong:** press *Undo publish* in the Editor (HOW_TO_UPDATE.md), or fix it and Publish again.
- **A change to the code or a setting broke the site:** the fastest way back is Cloudflare, *Workers & Pages → chazin-lab → Deployments*, find the last good version and choose *Rollback*. That takes effect at once, without a build. Then put the repository right so the next deploy does not bring the problem back: on GitHub, open the pull request that was merged and press *Revert*, and merge the pull request it makes (which deploys the old code again).
- **Without the dashboard:** `git revert -m 1 <the merge commit>` on `main` and push; *Deploy* publishes the old code in about two minutes. (`npx wrangler@4.170.0 rollback` does the same as the dashboard, given `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.)

After any rollback, check the site and its Editor at the addresses above.

## The Editor

Lab members change the site in the Editor: the site's own pages, drawn from the Draft, where clicking a member, a project, the mission or the contact details opens what can be changed about it. Every change is kept in the Draft (the `draft` branch) as it is made, and Publish puts the whole Draft on the site in one commit, as the person who pressed it. Anyone signed in to GitHub with *Write* access to this repository can use it.

To try the Editor without any of the setup below, run `npm run edit`: it edits a throwaway copy of the site through a stand-in for GitHub.

### Setting it up (once; already done)

These steps are recorded for setting it up again from nothing, for example under a new Cloudflare account.

1. **Cloudflare.** Create a Cloudflare account for the lab, with a shared lab email so it stays with the lab. Under *My Profile → API Tokens*, create a token from the *Edit Cloudflare Workers* template. Note the account ID (on the account's home page) and the token.
2. **Deploy once** to learn the address: add the repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (*Settings → Secrets and variables → Actions*), then run *Deploy* from the Actions tab. The site is at `https://chazin-lab.<account-subdomain>.workers.dev`; until step 4 its Editor says it is not set up. If the subdomain is not `chazinlab`, change `SITE_URL` in `lib/site-url.js` to match.
3. **The GitHub App.** In the `chazinlab` organization: *Settings → Developer settings → GitHub Apps → New GitHub App*.
   - Name: *Chazin Lab Editor*. Homepage URL: the site's address.
   - Callback URL: `<the site's address>/auth/callback`. Leave *Expire user authorization tokens* on.
   - Webhook: off.
   - Permissions: *Repository → Contents: Read and write*, and *Repository → Deployments: Read-only* (so the Editor can tell when a Publish is live). Nothing else.
   - *Where can this GitHub App be installed?*: *Any account*. Otherwise GitHub signs in only the organization's owners.
   - Create it, then *Generate a new client secret*, and install the app on `chazinlab/chazinlab.github.io` only.
4. **Hand the Worker its sign-in:** add the repository secrets `EDITOR_GITHUB_CLIENT_ID` (the app's *Client ID*), `EDITOR_GITHUB_CLIENT_SECRET`, and `EDITOR_SESSION_KEY` (a long random string: `openssl rand -base64 48`), then run *Deploy* again.
5. **GitHub Pages** (the old address): *Settings → Pages → Source: GitHub Actions*.
6. **Who can edit:** anyone with *Write* access to this repository ([HOW_TO_UPDATE.md, "Giving someone access"](HOW_TO_UPDATE.md#giving-someone-access)).

## Handing the site over

The site needs no regular looking after: content changes go through the Editor, and publications refresh themselves. What matters is that the accounts it runs on stay with the lab when people leave. Before the person who looks after the site leaves, go through this list with whoever takes over:

1. **GitHub organization owners.** At least two current lab members (one of them the PI or the lab manager) should be *Owners* of the `chazinlab` organization: *github.com/orgs/chazinlab/people*, find the person, *Change role → Owner*. Owners can give others access, change secrets, and reach the GitHub App.
2. **The Cloudflare account.** It must be under a lab email, not a personal one. To move it: sign in to Cloudflare, *Manage Account → Members → Invite*, invite the lab email as *Super Administrator*, accept the invitation from that inbox, then remove the personal member. Keep the lab email's password where the lab keeps shared passwords. **This is still to do: the account was set up under a personal email.**
3. **The GitHub App** (*Chazin Lab Editor*) belongs to the `chazinlab` organization, so any owner can manage it. Nothing to move.
4. **Secrets.** If someone who knew them leaves, make new ones and run *Deploy*:
   - `EDITOR_SESSION_KEY`: a new random string signs everyone out of the Editor (their unpublished changes are kept).
   - `EDITOR_GITHUB_CLIENT_SECRET`: generate a new one in the GitHub App, then delete the old one there.
   - `CLOUDFLARE_API_TOKEN`: roll the token in Cloudflare, *My Profile → API Tokens*.
5. **Domain.** The site is on a free workers.dev address, which needs no renewing. A domain of its own is renewed with whoever sold it: keep it under the lab's account and on auto-renew, or the site's address stops working.

## Moving to a domain of its own

The site's address is written in one place, `SITE_URL` in `lib/site-url.js`. Every page's canonical link and link preview, the sitemap, robots.txt, the forwarding pages at chazinlab.github.io and the link on each *Deploy* run follow it. To move the site to a domain such as `chazinlab.org`:

1. **Buy the domain under the lab**, with a shared lab email and auto-renew on, and add it to the lab's Cloudflare account (*Add a domain*; Cloudflare says which name servers to set where it was bought).
2. **Attach it to the Worker in `wrangler.jsonc`**, so every deploy keeps it: add `"routes": [{ "pattern": "chazinlab.org", "custom_domain": true }]` at the top level.
3. **The GitHub App** (*Chazin Lab Editor*): add `https://chazinlab.org/auth/callback` as a second callback URL, and set the homepage URL to the new address. Keep the workers.dev callback: the Editor signs in on whichever address it is opened at.
4. **Change `SITE_URL`** in `lib/site-url.js`, and the address in the first line of this README and in the table at the top of HOW_TO_UPDATE.md (`npm test` fails until both name the new one).
5. **Push to `main`**, which deploys. Check the new address, its `/edit/`, and that chazinlab.github.io now forwards there.

The workers.dev address keeps serving the site, so links to it keep working; its pages name the new address as the canonical one, so search engines move to it.

