# How to update the lab website

This guide is for lab members. You don't need to know how to code, and you don't need anyone's help beyond being given access once.

| What | Where |
|---|---|
| The website | https://chazin-lab.chazinlab.workers.dev |
| The Editor, where you change it | https://chazin-lab.chazinlab.workers.dev/edit/ |
| The code and content, on GitHub | https://github.com/chazinlab/chazinlab.github.io |

The old address, chazinlab.github.io, still works: it sends visitors on to the same page at the new one.

## Getting access (once)

1. **Make a GitHub account** at https://github.com/signup if you don't have one. It is free; a personal account is fine.
2. **Ask the lab manager** (or anyone listed as an *Owner* at https://github.com/orgs/chazinlab/people) to give your GitHub username access. They follow [Giving someone access](#giving-someone-access) below.
3. **Accept the invitation.** GitHub emails it to you; you can also find it at https://github.com/chazinlab/chazinlab.github.io/invitations. It expires after 7 days, so ask again if it has.
4. **Open the Editor** (link above) and click *Authorize* when GitHub asks. From then on the Editor remembers you on that browser.

If the Editor says *This GitHub account cannot change the site*, you are signed in to GitHub with an account that hasn't been given access (or the invitation isn't accepted yet). Check which account the message names.

### Giving someone access

For an owner of the `chazinlab` organization:

1. Go to https://github.com/chazinlab/chazinlab.github.io/settings/access.
2. Click *Add people*, type their GitHub username or email, choose the role **Write**, and click *Add*.
3. Tell them to accept the invitation from their email.

To take access away when someone leaves the lab, open the same page, find them, and click *Remove*.

To make someone an owner (so they can give others access): https://github.com/orgs/chazinlab/people, find them (invite them to the organization first if they aren't listed), then *Change role → Owner*. Keep at least two owners at all times, so the lab is never locked out.

## Using the Editor

The Editor shows the website's own pages. You change things where they are, and see each change at once.

- **Moving around:** the bar at the bottom has the pages (Home, Research, People, Publications, Contact). The links at the top of each page work too.
- **Changing something:** click it: a member's card, a project, a theme, the mission, the home page gallery, the contact details in the footer. A panel opens beside the page with everything about it. What you type shows on the page straight away.
- **Your changes are kept as you go.** The bar says *Saving…*, then *1 change not live yet*. You can close the browser and come back later; nothing is lost. Nobody sees them on the website until you press **Publish**.

### Common tasks

- **Add a member:** on the People page, click the dashed *+ Add a member* card. Fill in their name (as it should appear, e.g. *Jane Doe, Ph.D.*), role, bio, email, and photo. The page puts people in order by role and last name automatically.
- **When someone leaves:** click their card, then *Move to alumni…*, and say where they are now (or leave it empty). Their card leaves the People page, and they are listed with the alumni.
- **Update where an alumnus is now:** click their name in the alumni list on the People page.
- **Add a former member who was never on the site:** *+ Add a former member*, under the alumni list.
- **Roles** (Graduate Student, Postdoctoral Fellow, …) and the order they appear in: *Roles and their order…* at the top of the People page.
- **Research:** on the Research page, click a theme or a project to change it, *+ Add a project* under a theme, or *+ Add a research theme* at the bottom. The ↑ and ↓ buttons in a panel change the order. A project's *Key papers* are chosen from the publication list.
- **Home page:** click the mission sentence, the gallery of structures (to add, remove, reorder or caption its pictures; it shows one at a time, changing every few seconds), or the publications list (to choose which papers are featured; with none chosen, the five most recent show).
- **Contact details** (address, phone, email, directions link, "Joining the lab"): click them on the Contact page, or in the footer of any page.
- **Lab name, department, and the PI's name as PubMed writes it:** *Settings* in the bottom bar.
- **Removing something:** *Remove…* at the bottom of its panel. It asks first.

### Photos and figures

Pick any photo or image, even straight from a phone (iPhone photos included). The Editor makes it the right size and turns it upright. For a member, choose an upright head-and-shoulders photo. For a figure, always write a caption that describes it: it is also read aloud to people who can't see the image.

### Text formatting

Bios, summaries and descriptions can use simple formatting: a blank line starts a new paragraph, `*italic*`, `**bold**`, and `[a link](https://example.edu)`.

### Publish, Discard, Undo publish

- **Publish** puts all the changes not live yet on the website. The bar says *Going live…*; the site updates within a few minutes, and the Editor waits until it has (you can't make changes during that time). It then says *Your changes are live.*
- **Discard** throws away everything not yet published, and asks first. The website stays as it is.
- **Undo publish** appears just after a publish, and puts the website back as it was before it.

Everyone who edits shares one set of changes not live yet. If two people edit at once, both their changes are kept, and Publish publishes both.

## When something goes wrong

The bar at the bottom always says what is happening. What it can say, and what to do:

| The bar says | What to do |
|---|---|
| **Fix this before publishing: …** | A change would break the site, for example an email address that isn't one. The message names what; fix it and Publish becomes available again. |
| **Going live…** for a long time | Wait: it usually takes a few minutes, and never more than 15. The bar says the latest time it should be done by; after that it stops waiting and says what went wrong. |
| **Your last publish has not reached the site.** | Your changes are safe in the Editor. Open https://github.com/chazinlab/chazinlab.github.io/actions, click the newest *Deploy* run with a red ✗, and click the failed step to read why. Usually it is a content problem the message names; fix it in the Editor and Publish again. If a step failed for no reason you can see, click *Re-run jobs*. |
| **You were signed out.** | Reload the page and sign in again. Your changes are kept. |
| **… also changed on GitHub while you were editing.** | Someone changed the same thing directly on GitHub. Look at what they changed (the Actions or Commits page) before publishing over it. |
| **Something went wrong** / **GitHub asked the Editor to wait** | Wait a minute and try again. Your changes are safe. |

If the website itself shows something wrong after a publish, press **Undo publish** in the Editor (or fix it and publish again).

If the Editor says it *could not load* or *is not set up*, the site's setup needs attention; the README's [Handing the site over](README.md#handing-the-site-over) and [The Editor](README.md#the-editor) sections say how it is put together.

## Publications

The publication list comes from PubMed automatically: every paper with Dr. Chazin as an author (as *Settings* names him), not counting errata and preprints. It refreshes itself on the 1st of every month.

To refresh it now: open https://github.com/chazinlab/chazinlab.github.io/actions/workflows/refresh-publications.yml, click *Run workflow*, then the green *Run workflow* button. The website updates a few minutes after it finishes.

If a paper by someone else with the same name ever shows up, tell whoever looks after the website.

## Getting help

- **A change broke something and you can't tell why:** in the Editor, *Undo publish*.
- **The Editor itself won't open:** whoever looks after the website can change the content files directly on GitHub ([docs/editing-files-on-github.md](docs/editing-files-on-github.md)).
- **Words used here** (Theme, Project, Gallery, Member, Role, Alumnus, Key paper, Featured paper, Draft, Publish): [GLOSSARY.md](GLOSSARY.md).
- **How the site is built and hosted, and taking it over:** [README.md](README.md).
