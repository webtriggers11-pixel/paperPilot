# CHORE-002 — Deploy PaperPilot to the Oracle server (paperpilot.webtriggers.online)

**Status:** in-progress · **Priority:** P1 · **Opened:** 2026-12-12 · **Requested by:** human (chat: "deploy one more app ... in webtriggers subdomain as other done, also setup autodeploy script")

## Intent (one paragraph)

Run the existing Docker Compose stack on the shared Oracle server (hf-render, 140.238.167.251, ARM64)
the same way the other apps there are run: code in `/production/paperpilot/app` (git clone of
github.com/webtriggers11-pixel/paperPilot), a root-owned `/production/paperpilot/deploy.sh`
(pull → build → up, old version keeps serving while it builds), a `deploy paperpilot` entry in
`/usr/local/bin/deploy`, host nginx + certbot for `paperpilot.webtriggers.online`, and a Mac
shortcut `~/server-deploy/deploy-paperpilot.sh`. Production-only settings (HTTPS cookie, allowed
origin, no host ports except the frontend on 127.0.0.1:3030) live in a server-side compose
override, so no application code changes: NO behavior change in the repo.

## Done when

- [ ] `deploy paperpilot` on the server pulls `main`, builds, migrates and restarts; a failed build leaves the live app untouched
- [ ] https://paperpilot.webtriggers.online serves the client portal and `/api/v1/health/ready` returns 200
- [ ] `~/server-deploy/deploy-paperpilot.sh` deploys from the Mac; `deploy status` and the server's DEPLOY.md / SERVER-PATHS.md list the app
- [ ] All existing tests pass UNMODIFIED (no repo code changed)

## Modified tests (if any)

None.

## Approval

**Approved by:** human on 2026-12-12 (explicit chat request to deploy and set up the deploy script)
