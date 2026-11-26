# apps/admin-web — BuildCraft admin & management portal (reserved)

**Status: not started (directory reserved).** Phase 1 will scaffold a Next.js +
TypeScript app here, deployed as a **separate Vercel project** from the same
monorepo (ADR-0001 deployment topology).

It consumes the same `/api/v1` backend and Supabase Auth. Public Next.js env must
never contain privileged keys (spec §5).
