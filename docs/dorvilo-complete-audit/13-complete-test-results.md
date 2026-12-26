# Complete Test Results
- v285: npm test exit 0 after fixing 8 stale checks; operations-100 full pass.
- v286: npm test 437 checks exit 0; security-286 71/71; tenant isolation
  215/215; operations-100 1,067/0, 10,000 orders.
- v287: npm test 437 exit 0; short-secret boot + health verified locally.
- v288: npm test exit 0, 478 checks incl. frontend-protection-288 (34 checks);
  syntax node --check all JS; unauthenticated local probes in evidence file.
Failed/blocked: v286 Red Team specialist did not deliver; Docker image not
built; 200/500 concurrency NOT TESTED; real integrations NOT TESTED live.
