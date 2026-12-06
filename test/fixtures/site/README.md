# The fixture site

The content the tests run on (`content/` and `data/publications.json`, as text; `test/fixture-site.js` makes the pictures
and builds a throwaway copy of the site around them). Lab members' edits never touch it, and the monthly PubMed refresh
doesn't either: change it only together with the tests that name what is in it (for example the gallery's two slides
and `zoey-hao`).

The real content, which lab members change with every Publish, is checked by `test/live-content.test.js`, and only for
being content the build accepts.
