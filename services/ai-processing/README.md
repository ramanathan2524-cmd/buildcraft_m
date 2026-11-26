# services/ai-processing — ML / OCR / CV (reserved, gated)

**Status: not started (directory reserved); Phase 6, AI disabled by default.**

Python + FastAPI for specialized ML, document processing, and computer vision,
run **locally during development** (no paid GPU in early phases). Introduced only
when serverless limits prevent reliable processing, and only with explicit
approval + budgets. Provider credentials live on the backend only; uploaded/
retrieved content is treated as untrusted data, never as instructions (SECURITY.md §8).
