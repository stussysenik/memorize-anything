# Journal

## 2026-12-04

- Bootstrapped a static MVP, then replaced the folder contents with a Phoenix LiveView app in place (`/data/memorize-anything`) per owner direction.
- Implemented `MemorizePhxWeb.HomeLive` (session-state MVP): library CRUD, sectioned practice, modes (Reveal/Blanks/First letters/Type), progress, typed check, copy/export/import JSON hooks.
- Applied calm Scandinavian monochrome styling and removed default Phoenix home page/routes.
- Verification: `mix compile` passed; server returned `200` on `/` and rendered expected UI. Session storage is intentional for this MVP (no DB).
- Fixed practice rendering: HEEx template whitespace was being preserved by `white-space: pre-wrap`, stacking every word on its own line. Tokens now render through `practice_token`/`fill_token` components with exact spacing, blank inputs size to word length, type mode masks letters while keeping punctuation, and order mode no longer reserves the empty practice height. Verified with desktop/mobile screenshots and `mix precommit` (4 tests, 0 failures).
