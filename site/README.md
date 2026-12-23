# agent.foxleague.ai

The manual of the FoxLeague agent: install, keys, the dashboard, how it plays, safety, costs and help. Astro 7 and
Starlight 0.43, in the look of docs.foxleague.ai (the FoxLeague brand styles).

The versions are pinned in `package.json`; its `overrides` pin three packages that astro and Starlight bring in.
`@astrojs/markdown-remark` and those three stay at the last releases that run on the Node CI builds the site with
(22.18): their next releases ask for a newer one. `test/fix-1223/DEP-5.test.ts` checks every package of the lockfile
against that Node; the DEP-5 section of `docs/SECURITY-REVIEW.md` says why each version was chosen.

```sh
cd site
npm ci --ignore-scripts   # no install script of a package runs on your computer
npm run dev               # http://localhost:4321 while writing
npm run build             # static site in dist/
```

Pages are in `src/content/docs/`, the sidebar in `astro.config.mjs`. Screenshots of the dashboard come from a
throwaway demo install with made-up data; retake them after a dashboard change, from the repository root:

```sh
node --disable-warning=ExperimentalWarning site/scripts/screenshots.ts
```

The install videos at the top of the three install pages (`public/videos/`) are drawn by `site/scripts/videos/`
from the installers' own texts, on example values. When an installer line they show changes, `npm test` says so
(`test/install-videos.test.ts`) and they are drawn again: `site/scripts/videos/README.md` says how.

`public/og.png` is the link preview (1200×630) and `src/assets/hero.png` the home image, both from the launch
media canvas, with the FoxLeague Agent fox (the fox head with the AI brain) in the badge at the centre spot. A new
`og.png` raises the `?v=` of its address in `astro.config.mjs`: X and Telegram keep a card for days. `public/brand/`
holds the header logo (`logo.png`, the transparent fox), the tab icons (the same transparent fox) and the home
screen icon (the round badge: iOS paints a transparent one black).

## Serving it

agent.foxleague.ai is served as static files by the nginx of the maintainers' website server. The real address
and the deploy user are kept outside the repository: below, `<server address>` and `<deploy user>` stand for
them. DNS: `A agent → <server address>` in the foxleague.ai zone.

First time, on the server (with sudo):

1. `sudo mkdir -p /var/www/agent.foxleague.ai`, `sudo touch /var/www/agent.foxleague.ai.deploys` and
   `sudo chown -R <deploy user>:www-data` on both: the deploy runs as a user of its own, which has no sudo. Then
   install `nginx/agent.foxleague.ai.http-only.conf` as `/etc/nginx/sites-available/foxleague-agent`, link it from
   `sites-enabled`, `sudo nginx -t` and reload. (On a server with other sites, give the file a name that sorts
   after the site that should keep answering unknown hosts on 443.)
2. Once the DNS answers the server's address everywhere:
   `sudo certbot certonly --webroot -w /var/www/html -d agent.foxleague.ai` (renewal runs from certbot's timer).
3. Replace the file with `nginx/agent.foxleague.ai.conf` (http redirect plus the https site), `sudo nginx -t`,
   reload.

Every deploy, from your computer:

```sh
SITE_HOST=<deploy user>@<server address> ./site/deploy-site.sh
```

Or write `<deploy user>@<server address>` into `site/.host` once and run `./site/deploy-site.sh`: git ignores that
file, so it never leaves your computer.

It builds the current commit from a fresh clone (never from the working folder, so nothing uncommitted or
secret can ship), refuses a build that holds a key-like file, copies `dist/` to `/var/www/agent.foxleague.ai/`
and logs the commit in `/var/www/agent.foxleague.ai.deploys`.

After the first deploy the FoxLeague owner submits `https://agent.foxleague.ai/sitemap-index.xml` in Google
Search Console. The `Dockerfile` and `nginx.conf` here are an alternative for a host that runs containers.

## Launch day (done for v1.0.0)

Until the public release the install line and the repository address sat in an orange "Coming soon" frame and every
install page had a banner. On launch day the frames and the banners went, with the component that drew them
(`src/components/ComingSoon.astro`); the GitHub icon in `astro.config.mjs` opens the repository and the home page and
"Run it on a server" link it. `test/launch-v1/LAUNCH-1.test.ts` holds the pages to that.

This folder is not part of the release downloads (`.gitattributes`) or the server deploys.
