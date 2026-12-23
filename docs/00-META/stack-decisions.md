# Stack Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Worker app | PWA inside `apps/web` (`vite-plugin-pwa`, `html5-qrcode`) | One codebase, installs from the browser. Replaced the Expo app |
| Web framework | Vite + React + TypeScript | Fast DX, Tailwind v4 support |
| CSS | Tailwind CSS v4 | No PostCSS config, Vite plugin |
| Package manager | pnpm | Monorepo workspaces, efficient disk usage |
| Backend | Supabase | Auth, RLS, storage, edge functions, realtime |
| Auth (boss) | Supabase Auth (email/password) | JWT-based, triggers profile creation |
| Auth (worker) | PIN code via verify_pin() RPC | Simple, 5-attempt lockout |
| Hosting | Vercel | Git integration: preview per PR, production from `main` |
