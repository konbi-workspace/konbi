# Changelog

## 0.3.0 (2026-11-27)

- **Each person sees their own photos.** The plugin's key is the person's own Immich key,
  which Bulwark gets by itself from konbi's provisioning service: no sign-in step.
  "Connect Photos" (a tab and Allow) only shows on a Bulwark without provisioning.
- Admin setting is now just the Photos server (`serverUrl`); the shared POC key is gone.

## 0.1.0 (proof of concept, 2026-11-27)

- **Photos** in the app bar: the Immich timeline, newest first, month by month, as justified
  rows; months load as they near the screen, thumbnails when visible (6 at a time, memory
  cache), through Bulwark's proxy.
- Viewer: the picture's preview size; videos under 25 MB as a blob; arrows and Esc.
- One Immich key set by the administrator (no per-user connect yet: SPEC M0).
- Footer with thumbnail timings and proxy-limit waits, for the M0 measurements.
