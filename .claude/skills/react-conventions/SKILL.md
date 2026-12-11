---
name: react-conventions
description: Frontend conventions for PaperPilot. Use when writing or reviewing anything in apps/frontend - components, API calls, styles or tests.
---

# Frontend conventions (researched 2026-12-11)

- **API calls:** only through `src/api/client.ts`. It adds `/api/v1` and throws `ApiError` with the API's problem body. Show `error.message`; keep `problem.request_id` for support.
- **Effects that fetch:** pass an `AbortSignal` and abort in the cleanup function.
- **TypeScript:** `verbatimModuleSyntax` and `erasableSyntaxOnly` are on, so use `import type` and avoid enums and constructor parameter properties.
- **Lint:** oxlint with warnings treated as errors (ADR-0002).
- **Tests:** next to the file they test. Find elements by role or text, not by class. Stub `fetch` with `vi.stubGlobal`; the config restores it after each test.
- **Dependencies:** ask the human first.
