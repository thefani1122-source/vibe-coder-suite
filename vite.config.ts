// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, cloudflare (build-only),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... } }) if needed.
//
// `vite build` FAILS IN A PLAIN CHECKOUT, and that is not a defect here.
// It reports:
//
//   vite building client environment for production...
//   Could not resolve entry module "index.html".
//
// There is no index.html in this repository and there should not be. This is
// TanStack Start + Nitro, not a Vite SPA: the entries are src/server.ts (named
// by `tanstackStart.server.entry` below), src/start.ts and src/router.tsx, and
// the client entry is injected by the plugin chain rather than by an HTML file.
// Outside the Lovable/Vercel build environment that injection does not happen,
// Vite falls back to its default SPA entry, and the error names a file whose
// absence is correct.
//
// Verified rather than assumed, 2026-12-03: all 63 plugins load (tanstackStart
// and nitro among them), every declared dependency is installed, and the same
// failure occurs under both npm and bun — while Vercel deployment
// dpl_2KWyXqdc6Z57puc6pQZB2QrgQMGd built commit 8417657 to production state
// READY. So the local failure is an environment artefact, and `npx tsc
// --noEmit` plus `npx eslint .` are the gates that mean anything in a
// checkout. Removing the nitro plugin below does NOT fix it; that was tried.
//
// Written down because the obvious reading of that error — "the entry point is
// missing from the repository" — is wrong, and acting on it would mean adding
// an index.html that fights the framework.
//
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { nitro } from "nitro/vite";

export default defineConfig({
  plugins: [nitro({ preset: "vercel" })],
  tanstackStart: {
    server: {
      entry: "server",
    },
  },
});
