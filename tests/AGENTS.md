# Public game checks

Run the offline release checks with `node --test tests/games.test.mjs tests/release.test.mjs`.
They compare the files, local links, trace digests and scores.

## Browser checks

`gallery.browser.mjs` is a separate, opt-in test of the served static site.
It needs Node 22 and an existing Playwright package with its Chromium browser.
Set `PLAYWRIGHT_DIR` to the directory containing Playwright's package.json.
Use the pinned Node wrapper in a workspace that provides one.

```sh
node tests/gallery.browser.mjs --gallery https://boracode-org.github.io/gebeta/ --evidence "$EVIDENCE"
```

Alternatively set `GALLERY_URL` and `GALLERY_EVIDENCE` and run
`node --test tests/gallery.browser.mjs`. Use an approved HTTPS gallery with a trailing slash.
Set the evidence path to a new folder outside this repository, under an existing private parent.
Keep the screenshots and run records out of the public tree.

The test opens clean contexts, clicks the two featured links, taps or clicks a pit and waits
for the displayed counts to change. It reveals the grades in both phone themes and on desktop.
It also opens all 16 archive links on desktop and checks titles, board visibility and page errors.
Review the screenshots for blank, cropped or obstructed boards. Emulation does not establish
physical phone playback. The test blocks cross-origin requests, redirects and submissions.
