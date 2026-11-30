# How to update the lab website

You don't need to know how to code. Everything you'll change is plain text in the `content/` folder.

> **Where things are:** the code lives at https://github.com/chazinlab/chazinlab.github.io and the live site is https://chazinlab.github.io.

## The easy way: the Editor

The Editor shows the website's own pages, and lets you change them where they are. Ask whoever looks after the website for its address and for access (you need a GitHub account), then:

1. **Open the Editor** and sign in with GitHub.
2. **Click what you want to change**: a member's card, a project, the mission, the contact details. A panel opens beside the page with everything about it; what you type shows on the page straight away.
3. **Add** a member, a former member, a project or a theme with the dashed *+ Add* buttons on the page. *Settings* in the bar at the bottom holds the lab's name and the list of roles.
4. **Publish** when you're done. Your changes are kept as you make them (the bar says *not live yet*), so you can stop and come back later; nobody sees them until you press Publish. The site updates within a few minutes.

- **Photos:** pick any photo, even straight from a phone; the Editor makes it the right size.
- **Text** such as bios and descriptions can use simple formatting: a blank line starts a new paragraph, `*italic*`, `**bold**`, `[a link](https://example.edu)`.
- **Changed your mind?** *Discard* throws away everything not yet published. Just after publishing, *Undo publish* puts the site back.
- If something would break the site (an email address that isn't one, say), the bar says what to fix, and Publish waits until it's fixed.

Everything below is the other way: editing the files on GitHub directly. It still works, and is how to change anything the Editor doesn't cover.

## The basics: editing a file on GitHub

1. Go to the website's repository on GitHub and open the file you want to change.
2. Click the **pencil icon** (Edit this file).
3. Make your change.
4. Click **Commit changes…**, write a short note such as "Update Jane's bio", and confirm.

The website rebuilds itself within a few minutes. If something is wrong with the file, the old version of the site stays up, and GitHub shows a red ✗ next to your change. Click it to see which file and line need fixing.

## How content files are laid out

Each current member and project is one `.md` file. The part between the two `---` lines holds **settings**; the text below them is what appears on the page:

```markdown
---
name: Jane Doe
role: Graduate Student
---

Jane studies how proteins repair damaged DNA. Outside the lab she plays the cello.
```

- Lines starting with `#` inside the settings are notes. They're ignored, so you can "switch on" a setting by deleting the `#`.
- If a value contains a colon (`:`), wrap it in quotes: `caption: 'RPA: the single-stranded DNA binding protein'`.
- Anything marked `[Placeholder]` still needs real text.

## Common tasks

### Add a new lab member
1. Open `content/people/current/` and copy any existing file. Name the copy after the person, for example `jane-doe.md`.
2. Change `name` and `role`. Then write their bio below the `---`.
   - The page places people by `role` automatically, and sorts people with the same role by last name, so there is nothing to renumber.
   - `role` must match one of the roles listed in `content/people/roles.yaml` exactly, including capital letters. To use a new role, or to change which roles come first, edit the list in that file.
3. **Photo (optional):** upload a head-and-shoulders photo, upright (taller than wide), about 800 x 1000 pixels (see [Image sizes](#image-sizes)), to `content/people/current/photos/` (for example `jane-doe.jpg`), then add the line `photo: ./photos/jane-doe.jpg` to the settings.
4. **Email (optional):** add `email: jane.doe@vanderbilt.edu`.

### When someone leaves the lab
1. Open `content/people/alumni.yaml`, the list of all alumni, and add two lines for them anywhere in the list:
   ```yaml
   - name: Jane Doe
     now: Postdoctoral Fellow, Stanford University
   ```
   `now` is where they are today; leave that line out if you don't know yet. The People page sorts alumni by last name automatically. Each name may be listed only once.
2. Delete their file (and photo) from `content/people/current/`.

### Update where an alumnus is now
Open `content/people/alumni.yaml`, find their name, and change the `now` line below it.

### Add or edit a research project
- Projects live in `content/research/`, one file per project.
- `theme` is the file name of a theme in `content/themes/`, without `.md`, for example `genome-maintenance`.
- `order` sets the project's position within its theme: lower numbers come first, and the numbers don't need to run without gaps.
- **Figure:** upload the image to `content/research/figures/`, then set `figure: ./figures/your-image.png`. Always write a `caption` that describes the image. See [Image sizes](#image-sizes) before uploading.
- **Key papers:** list PubMed IDs (the number at the end of a PubMed link), for example `keyPapers: [38500596, 38466836]`. The paper must already be on the Publications page.

### Edit or add a research theme
Themes live in `content/themes/`, one file per theme. Change `name` or the summary text below the `---`. To add a theme, copy an existing theme file and give it a new file name (for example `metal-homeostasis.md`). Projects then use that file name as their `theme`. `order` sets the theme's position on the Home and Research pages.

### Change the home page text or figure
Edit `content/pages/home.md`. The sentence below the `---` is the mission statement. To add the figure, upload the image to `content/pages/` and set `figure: ./your-image.png`. Always keep a `caption` that describes the image. See [Image sizes](#image-sizes) before uploading.

### Feature papers on the home page
In `content/pages/home.md`, list PubMed IDs: `featuredPapers: [38500596, 38466836]`. Leave it as `[]` to show the five most recent papers instead.

### Change the address, email, directions link or "Joining the lab" text
Edit `content/pages/contact.md`. The settings at the top hold Dr. Chazin's name, the email, the phone number, the address (one line per `-`) and the directions link. The text below the `---` is the "Joining the lab" section. The address also appears in the footer of every page.

### Change the lab's name or department

Edit `content/site.yaml`. `name` and `affiliation` appear at the top of the home page and in every page's title. `piPubmedName` is how PubMed writes Dr. Chazin's name: it is shown in bold in citations, and the publication list is every PubMed paper with that author.

### Image sizes

The website shrinks every image for visitors automatically, but the file you upload is kept in the project's history forever, so please don't upload straight from a camera or phone.

- **Headshots:** about 800 x 1000 pixels (upright), and no smaller than 400 x 500. Under 500 KB.
- **Figures and the home page photo:** about 1600 pixels wide. Under 1 MB.
- Use `.jpg` for photos and `.png` for diagrams with text or sharp lines.

To shrink an image on a Mac, open it in Preview, choose **Tools > Adjust Size…**, set the width or height, and save. On Windows, open it in Photos and choose **Resize image**.

## Publications

The publication list comes from PubMed automatically: every paper matching `Chazin WJ[Author]`, not counting errata and preprints. **Don't edit `data/publications.json` by hand.** It gets replaced every time the list refreshes.

- New papers usually show up within a month.
- To refresh right away, someone with the code on their computer runs `npm run publications`.
- If a paper by a different "Chazin WJ" ever shows up, ask whoever maintains the site to adjust the PubMed search in `scripts/fetch-publications.js`.

## Getting help

If a change breaks the build and you can't tell why, undo it: on GitHub, open the file's **History**, open the previous version, and copy its text back.
