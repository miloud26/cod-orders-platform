# Functional Audit
Implemented+tested: auth, registration, password change, multi-tenancy, employees,
roles (admin/confirmation only), orders, Google Sheets import, duplicate detection
(phone+product), confirmation workflow, delivery (Accuratess), tracking, returns,
cancellations, COD/finance, reconciliation discrepancy detection, reports/KPI,
Meta integration, notifications/push, audit log, settings, API, error handling.
Not implemented: projects/stores as SaaS entities, invitations, password recovery,
fine RBAC (delivery/finance/marketing/viewer), billing/entitlements, queues/
background workers as separate system (in-process timers). Untested: real
Meta/Accuratess/Sheets/Telegram/Push integrations live, multi-instance.
Detail: ../dorvilo-final-readiness/02_WORKFLOWS_FINANCE.md, 08_ARCHITECTURE_MODULES.md.
