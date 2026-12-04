# ScreenRoom — GitHub + hosting setup

See also `DEPLOY.md` (deploy guide: repo blocker, Pages settings, peer-URL
swap list). This file is the short version.

## 1. Before pushing: check for secrets

```shell
cd ~/workspace/open-agentic-web-challenge
grep -ri "sk-\|api[_-]\?key\|bearer\|password" --include="*.js" --include="*.json" --include="*.md" screenroom tidewhistle . --exclude-dir=runtime | grep -vi "api key required\|your ai provider key\|api_key" || echo "no secrets found"
```

The only "key" mentions should be the runtime's generic "API key required"
badge text and the settings-panel copy. No real key, token or personal data
may be in the repo. (The mock candidates Alex Chen / Priya Nair are fictional.)

Checked 2026-12-05: clean. Only generic grounding text ("never ask for
passwords"), settings copy, and fake `AIzaFAKE` / `otk_FAKE` test
placeholders. No `.env` files in either tree.

## 2. Create the public repo + push

Repo: **`chenhuiyu/screenroom`** (public, empty — no README / .gitignore /
licence; they are pushed from here).

**Blocked 2026-12-05:** the GitHub connector (`create_repository`) fails
with `403 Resource not accessible by integration` — the Muse GitHub App
cannot create repos under a personal account — and `gh` is not logged in on
this machine. Create the repo **by hand on github.com** (or via a browser
task in her GitHub session), then push with the connector's snapshot push
(manifest already built at `/tmp/screenroom-push-paths.txt`, 161 files):

```shell
cd ~/workspace/open-agentic-web-challenge
/opt/hatch/bin/github push-files --owner chenhuiyu --repo screenroom \
  --branch main --message "ScreenRoom: agentified first-round interview site for the Open Agentic Web Challenge" \
  --source-dir ~/workspace/open-agentic-web-challenge \
  --paths-file /tmp/screenroom-push-paths.txt
```

Staged: root docs (`README.md`, `LICENSE`, `.gitignore`, `SUBMISSION.md`,
`DEMO_SCRIPT.md`, `GITHUB.md`, `DEPLOY.md`) + `screenroom/` + `tidewhistle/`.
NOT staged: `site/` (prototype), `spec-repo/`, `tests/`, `serve.py`,
`STATUS.md`, `research-2026-12-05.md`. The two binary font files
(`tidewhistle/fonts/*.woff2`) are excluded — snapshot push accepts UTF-8
only; add them later by another route (guesthouse falls back to system
fonts without them).

Verified 2026-12-05 before the push attempt: screenroom tests **44/44**,
`build_network.mjs --check` clean, tidewhistle tests **40/40**.

## 3. Host both sites (Cloudflare Pages, free tier)

Two Pages projects from the **same repo**:

| Project | Production branch | Root directory | Build command | Output |
|---|---|---|---|---|
| `screenroom` | `main` | `screenroom` | *(none — static)* | *(root)* |
| `tidewhistle-guesthouse` | `main` | `tidewhistle` | *(none — static)* | *(root)* |

The `_headers` file in each folder sets `Access-Control-Allow-Origin: *` on
the agent files. Both sites must be live on **https** and stay live until
judging ends (Jan 18, 2027).

## 4. Point ScreenRoom at the live guesthouse (do this AFTER step 3)

Local URLs do not work on the public site. Replace in
`screenroom/screenroom.hocon` (the `tools` entry and `link_labels`) and in
`screenroom/agent-manifest.json` (`allowed_peers`):

- `http://127.0.0.1:8080/tidewhistle_guesthouse` → `https://<tidewhistle-pages-url>/tidewhistle_guesthouse`
- `http://127.0.0.1:8080` → `https://<tidewhistle-pages-url>`

Then rebuild, re-test and re-verify:

```shell
cd screenroom
node ../spec-repo/skills/agentify-website/scripts/build_network.mjs screenroom.hocon --manifest agent-manifest.json
node ../spec-repo/skills/agentify-website/scripts/build_network.mjs screenroom.hocon --manifest agent-manifest.json --check
node --test "tests/*.test.mjs"
node ../spec-repo/skills/agentify-website/scripts/check_partner.mjs https://<tidewhistle-pages-url>/tidewhistle_guesthouse --origin https://<screenroom-pages-url>
git add -A && git commit -m "Point ScreenRoom at the live guesthouse peer" && git push
```

Also update the guesthouse link in `screenroom/index.html` (`#partner-note`,
currently `http://127.0.0.1:8080/`) to the live guesthouse URL.

## 5. Fill in the submission

Put the two Pages URLs, the repo URL and the YouTube URL into
`SUBMISSION.md`, then submit on DevPost by **Jan 10, 2027 SGT**.
