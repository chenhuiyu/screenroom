# ScreenRoom — deploy guide (Cloudflare Pages, free tier)

Status 2026-12-07 ~21:50 SGT: **Real LLM interviewer + live peer call** —
pushed to `main` (commit `b94fafe9cfc1d7cc6c809458cc9ecbed92d1fd6d`, 171 files), Cloudflare auto-deploy:
`llm-interviewer.js` (adaptive follow-ups + LLM rubric scoring with quoted
evidence, heuristic stays as labelled fallback), `network-graph.js` trace
step 5 now a real peer call through the runtime with the consent card,
`activity.js` live feed. Tests screenroom **107/107**, Tidewhistle 34/34,
`check_partner` live both ways clean. See STATUS.md milestone.

Status 2026-12-07 ~21:30 SGT: **Award version LIVE** — pushed to `main`
(commit `4806ddf1672257ec815f9c8cc7a4223bff508b6b`, 166 files), Cloudflare
auto-deploy verified: demo mode + network graph on
https://screenroom-5br.pages.dev/, Tidewhistle Workspace copy on
https://tidewhistle-guesthouse.pages.dev/. See STATUS.md "拿奖版" milestone.

Status 2026-12-07 ~21:00 SGT: **LIVE on Cloudflare Pages** — ScreenRoom
https://screenroom-5br.pages.dev/ and Tidewhistle
https://tidewhistle-guesthouse.pages.dev/ (both verified rendering by the
browser 2026-12-07 20:57–20:58 SGT). **Peer-URL swap done** (this file §2):
all 6 localhost spots now point at the live https URLs; networks rebuilt,
`--check` clean, screenroom tests **44/44**, tidewhistle **40/40**,
`check_partner.mjs` clean both ways against the live URLs. Re-push of the 8 changed files done 2026-12-07 ~21:04 SGT, commit
`ae6725f6b48b87be48d4b17a099a4e3c5b17265e` (remote verified: raw
`screenroom/links.json` shows the live guesthouse URL, raw
`tidewhistle/bridge/bridge-actions.js` CALLERS is the live ScreenRoom URL).
Previous push: https://github.com/chenhuiyu/screenroom, `main`, commit
`61e0fae8d732a82e55ee80ac4dcce4bc9e6b8106` (161 files; remote verified:
`screenroom/agent-manifest.json` + `tidewhistle/index.html` present, raw
manifest public and valid JSON).

## 0. Repo — DONE (was blocked, Yvette created it by hand)

Repo `chenhuiyu/screenroom` (public, empty) was created by Yvette on
github.com 2026-12-05. The push used the connector snapshot-push route
(manifest `/tmp/screenroom-push-paths.txt`, rebuilt 2026-12-05; 161 files,
~4.6 MB, no binary fonts — `tidewhistle/fonts/*.woff2` excluded, snapshot
push is UTF-8 only). The `create_repository` 403 and `gh`-not-logged-in
blockers no longer apply. Sync record saved at
`~/workspace/open-agentic-web-challenge.muse-github-snapshot-sync.json`.

**Fonts caveat:** `tidewhistle/fonts/fredoka.woff2` and
`tidewhistle/fonts/nunito.woff2` are binary, and the connector's snapshot
push only accepts UTF-8 files — so they are NOT in the manifest. The
guesthouse page will fall back to system fonts until the fonts are added by
another route (e.g. `gh` after a login, or drag-and-drop upload on
github.com). The site works without them; only the typography changes.
`fonts/Fredoka-OFL.txt` and `fonts/Nunito-OFL.txt` (licences, text) ARE
included.

Pre-push checks done 2026-12-05: secret grep clean (only generic "never ask
for passwords" grounding text, settings-panel copy, and fake `AIzaFAKE` /
`otk_FAKE` test placeholders); screenroom tests **44/44**;
`build_network.mjs --check` clean; tidewhistle tests **40/40**; no `.env`
files anywhere in the two trees.

## 1. Cloudflare Pages projects — DONE 2026-12-07

Two Pages projects from the **same repo**, free tier, static, no build step:

| Project | Production branch | Root directory | Build command | Output |
|---|---|---|---|---|
| `screenroom` | `main` | `screenroom` | *(none)* | *(root)* |
| `tidewhistle-guesthouse` | `main` | `tidewhistle` | *(none)* | *(root)* |

In Cloudflare: Pages → Create → Connect to Git → pick `chenhuiyu/screenroom`
→ set the root directory per row above → Framework preset "None" → Save and
Deploy. Both sites must be live on **https** and stay live until judging ends
(Jan 18, 2027).

Live URLs (2026-12-07): `screenroom` → **https://screenroom-5br.pages.dev/**
(note: Cloudflare assigned `screenroom-5br`, not `screenroom`);
`tidewhistle-guesthouse` → **https://tidewhistle-guesthouse.pages.dev/**.
Deploy note: the GitHub OAuth "Authorize" button was greyed out for the
automated browser twice; Yvette clicked it herself, then approved the sudo-mode
check in GitHub Mobile (digits 36), and the browser finished both projects.

`_headers` in each folder is already correct (`#` comments; CORS
`Access-Control-Allow-Origin: *` on `agent-manifest.json`, `*.network.json`,
`links.json`, `agent-mcp.json`, `.well-known/*`, `bridge/*`; CSP rule for
`/runtime/sandbox-worker.js`). `index.html`, `agent-manifest.json` and the
network JSON are at each site root.

## 2. Point the sites at each other — DONE 2026-12-07 ~21:00 SGT

Let `S` = ScreenRoom Pages URL, `T` = Tidewhistle Pages URL
(`S` = `https://screenroom-5br.pages.dev`,
`T` = `https://tidewhistle-guesthouse.pages.dev`).

### ScreenRoom → live guesthouse

| # | File | Line | Old | New |
|---|---|---|---|---|
| 1 | `screenroom/screenroom.hocon` | 43 (`link_labels`) | `http://127.0.0.1:8080/tidewhistle_guesthouse` | `https://T/tidewhistle_guesthouse` |
| 2 | `screenroom/screenroom.hocon` | 123 (`tools`) | `http://127.0.0.1:8080/tidewhistle_guesthouse` | `https://T/tidewhistle_guesthouse` |
| 3 | `screenroom/agent-manifest.json` | 1 (`allowed_peers`) | `http://127.0.0.1:8080` | `https://T` |
| 4 | `screenroom/links.json` | 1 | `http://127.0.0.1:8080/tidewhistle_guesthouse` | `https://T/tidewhistle_guesthouse` |
| 5 | `screenroom/index.html` | 101 (`#partner-note`) | `http://127.0.0.1:8080/` | `https://T/` |
| — | `screenroom/screenroom.network.json` | 21, 55 | (generated — do not hand-edit; regenerated by the rebuild below) | |

### Tidewhistle → live ScreenRoom

| # | File | Line | Old | New |
|---|---|---|---|---|
| 6 | `tidewhistle/bridge/bridge-actions.js` | CALLERS | `http://localhost:8081` | `https://S` |

Then rebuild, re-test and re-verify:

```shell
cd screenroom
node ../spec-repo/skills/agentify-website/scripts/build_network.mjs screenroom.hocon --manifest agent-manifest.json
node ../spec-repo/skills/agentify-website/scripts/build_network.mjs screenroom.hocon --manifest agent-manifest.json --check
node --test "tests/*.mjs"
node ../spec-repo/skills/agentify-website/scripts/check_partner.mjs https://T/tidewhistle_guesthouse --origin https://S
git add -A && git commit -m "Point ScreenRoom at the live guesthouse peer" && git push
```

**Resolved 2026-12-05 — Tidewhistle's harbor-tours peer removed:** the `marrow_point_harbor_tours` tool + `link_labels` entry (plus its instruction line and boat-trip sample query) were deleted from `tidewhistle/tidewhistle_guesthouse.hocon`, `agent-manifest.json` updated to match (sample query + `http://localhost:8081` dropped from `allowed_peers`), network rebuilt (`build_network.mjs` + `--check` clean), tidewhistle tests still 40/40, `check_partner.mjs` clean both ways. (The `little_oven_pizza` peer at `[::1]:8083` was also removed 2026-12-05 — hocon tool + `link_labels` + `partner_rules` + instruction line deleted, `agent-manifest.json` `allowed_peers` now empty, bridge CALLERS keeps only ScreenRoom's `http://localhost:8081`; network rebuilt, `--check` clean, tidewhistle tests 40/40, `check_partner.mjs` clean both ways. Tidewhistle now calls no partner sites; at deploy, swap only `bridge/bridge-actions.js` CALLERS `http://localhost:8081` → `https://S`.)

## 3. After hosting

- Put the two Pages URLs, the repo URL and the YouTube URL into
  `SUBMISSION.md`, then submit on DevPost by **Jan 10, 2027 SGT**
  (deadline Jan 12, 2027 00:00 SGT).
- Real-browser check on the hosted sites (panel chat with a key + live
  cross-site peer call) + screenshots — still open, needs her browser.
- Demo video: she records it on camera (< 2 min, public YouTube). A
  screen-only draft can be cut first from the hosted sites — see
  `DEMO_SCRIPT.md` → "Screen-only draft video".
