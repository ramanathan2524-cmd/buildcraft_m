# apps/background-worker — durable job runner (reserved)

**Status: not started (directory reserved).** A reusable server-side job handler
invoked by a **protected endpoint** (guarded by `CRON_SECRET`) or a local polling
worker in development.

Design (ARCHITECTURE.md §6): claims bounded batches from the `jobs` table
transactionally, with retries, dead-letter, stale-lease recovery, and idempotency.
No in-memory queues; no reliance on exact-time cron firing. Long AI/OCR/export
work is split into resumable batches.
