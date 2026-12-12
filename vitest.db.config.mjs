// Database tests only: `npx vitest run --config vitest.db.config.mjs`.
// They run the SQL in supabase/migrations inside PGlite (Postgres compiled
// to WebAssembly), so no Supabase project, Docker or network is needed.
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ['supabase/tests/**/*.test.mjs'],
    environment: 'node',
    globals: false,
    // Each test file boots its own in-memory Postgres.
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
})
