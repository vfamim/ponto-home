# Project Charter

## Project Name
Ponto Home

## Purpose
Time-tracking PWA for domestic staff with a boss dashboard for monitoring.

## Scope
- Worker PWA (`/worker`): clock-in/out via PIN + QR scan + GPS
- Boss dashboard (`/admin`): manages workers, views time logs, exports CSV
- Both live in the same Vite/React app (`apps/web`)
- Backend (Supabase): Auth, database, storage, edge functions

The original Expo mobile app, the selfie step and the APK distribution were dropped.

## Success Criteria
- Workers can clock in/out by choosing the action and scanning the QR code
- Boss can register workers, view real-time status, export time logs
- Installable from the browser (no app store)
