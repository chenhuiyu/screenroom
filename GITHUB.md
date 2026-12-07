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

**Done 2026-12-05 ~03:52 SGT:** Yvette created the repo by hand on github.com
(public, empty); pushed 161 files to `main`, commit
`61e0fae8d732a82e55ee80ac4dcce4bc9e6b8106` (remote verified: manifest +
guesthouse index present; raw manifest public and valid JSON). The
`create_repository` 403 blocker no longer applies. Sync record saved.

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
only; add them later by another route (workspace falls back to system
fonts without them).

Verified 2026-12-05 before the push attempt: screenroom tests **44/44**,
`build_network.mjs --check` clean, tidewhistle tests **34/34** (the earlier
"40/40" counted harness files; the suite itself is 34 tests).

## 3. Host both sites (Cloudflare Pages, free tier)

Two Pages projects from the **same repo**:

| Project | Production branch | Root directory | Build command | Output |
|---|---|---|---|---|
| `screenroom` | `main` | `screenroom` | *(none — static)* | *(root)* |
| `tidewhistle-guesthouse` | `main` | `tidewhistle` | *(none — static)* | *(root)* |

The `_headers` file in each folder sets `Access-Control-Allow-Origin: *` on
the agent files. Both sites must be live on **https** and stay live until
judging ends (Jan 18, 2027).

## 4. Point ScreenRoom at the live workspace (do this AFTER step 3) — DONE 2026-12-07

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

Also update the workspace link in `screenroom/index.html` (`#partner-note`,
currently `http://127.0.0.1:8080/`) to the live workspace URL.

## 5. Fill in the submission

Put the two Pages URLs, the repo URL and the YouTube URL into
`SUBMISSION.md`, then submit on DevPost by **Jan 10, 2027 SGT**.
