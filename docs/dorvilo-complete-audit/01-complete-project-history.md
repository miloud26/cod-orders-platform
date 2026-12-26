# Complete Project History
Chronology v281->v288 with request/discovery/fix/commit/production per release:
see 01_HISTORY_V281_V286.md (v281-v286) plus:
- v287 (2026-12-26): v286 boot refusal on short APP_SECRET crashed all /api/*
  in production (FUNCTION_INVOCATION_FAILED, screenshot evidence). Fix: warn,
  do not crash; secret value unchanged to avoid orphaning encrypted secrets.
  Commit 08d74cf0a819f4b56dcdf206a5623d8f4c2a0a35. VERIFIED live by parent browser
  task pending at audit time / recorded in deployment file.
- v288 (2026-12-26): owner ordered removal of public original app.js. Source
  moved to frontend-src/ (local, gitignored, not pushed); public/ now Terser
  minified+mangled, comments stripped (JS/CSS/HTML), no source maps, .map/config
  404, zones.json emptied, zones via authenticated /api/delivery/zones?full=1.
  Evidence: evidence/v288-frontend-protection-evidence.txt. VERIFIED locally.
Earlier history before v281: HISTORICAL EVIDENCE UNAVAILABLE in this audit scope
beyond memory/topic files; not fabricated.
