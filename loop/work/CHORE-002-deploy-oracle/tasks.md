# Tasks CHORE-002 — Deploy PaperPilot to the Oracle server

Server-side work; nothing under `apps/` changes.

- [x] T1: server folder, secrets env (generated once), compose override, deploy.sh · files: server only · parallel: no
- [x] T2: host nginx site + certbot (needs DNS A record `paperpilot` → 140.238.167.251) · files: server only · parallel: no
- [x] T3: `deploy paperpilot` + status entry, Mac shortcut, server DEPLOY.md / SERVER-PATHS.md rows · files: server, ~/server-deploy · parallel: no
