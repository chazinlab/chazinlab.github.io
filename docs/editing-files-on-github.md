# Editing the content files on GitHub

For whoever looks after the website. Lab members change the site in the Editor ([HOW_TO_UPDATE.md](../HOW_TO_UPDATE.md)); this is the way around it, for when the Editor can't be used, or for something it doesn't cover. Everything the Editor does is a change to these files.

## Editing a file on GitHub

1. Go to https://github.com/chazinlab/chazinlab.github.io and open the file you want to change.
2. Click the **pencil icon** (Edit this file).
3. Make your change.
4. Click **Commit changes…**, write a short note such as "Update Jane's bio", and confirm.

The website rebuilds itself within a few minutes. If something is wrong with the file, the old version of the site stays up, and GitHub shows a red ✗ next to your change. Click it to see which file and line need fixing.

To undo a change made this way, open the file's **History**, open the previous version, and copy its text back.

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

### Change the home page text or gallery
Edit `content/pages/home.md`. The sentence below the `---` is the mission statement. The `gallery` lists the pictures shown at the top of the page, one at a time and in that order. To add one, upload the image to `content/pages/` and add a slide with an `image` and a `caption` that describes it:

```yaml
gallery:
  - image: ./radx-structure.jpg
    caption: 'Cryo-EM structure of the RADX trimer bound to single-stranded DNA.'
  - image: ./your-image.png
    caption: 'What the picture shows.'
```

See [Image sizes](#image-sizes) before uploading.

### Feature papers on the home page
In `content/pages/home.md`, list PubMed IDs: `featuredPapers: [38500596, 38466836]`. Leave it as `[]` to show the five most recent papers instead.

### Change the address, email, directions link or "Joining the lab" text
Edit `content/pages/contact.md`. The settings at the top hold Dr. Chazin's name, the email, the phone number, the address (one line per `-`) and the directions link. The text below the `---` is the "Joining the lab" section. The address also appears in the footer of every page.

### Change the lab's name or department

Edit `content/site.yaml`. `name` and `affiliation` appear at the top of the home page and in every page's title. `piPubmedName` is how PubMed writes Dr. Chazin's name: it is shown in bold in citations, and the publication list is every PubMed paper with that author.

## Image sizes

The website shrinks every image for visitors automatically, but the file you upload is kept in the project's history forever, so please don't upload straight from a camera or phone.

- **Headshots:** about 800 x 1000 pixels (upright), and no smaller than 400 x 500. Under 500 KB.
- **Figures and the home page gallery:** about 1600 pixels wide. Under 1 MB. A gallery picture on a white background blends into the page.
- Use `.jpg` for photos and `.png` for diagrams with text or sharp lines.

To shrink an image on a Mac, open it in Preview, choose **Tools > Adjust Size…**, set the width or height, and save. On Windows, open it in Photos and choose **Resize image**.
