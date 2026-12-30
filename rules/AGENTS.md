# Disk Reviewer Safe Cleanup Policy

When working on macOS and the user asks to inspect disk usage, free up space, clean build caches, remove old Xcode/Flutter/Gradle/npm/pub caches, clean leftover AI coding agent worktrees, or hits a low-disk-space (`ENOSPC`) error:

1. **Audit first with Disk Reviewer MCP** (`scan_disk_overview`, `scan_developer_junk`, or `scan_large_files`) instead of running ad-hoc `du` walks or destructive `rm -rf` commands.
2. **Never delete files automatically** as part of a disk audit. Respect Disk Reviewer's risk tiers:
   - `safe`: locally regenerable build output (e.g. DerivedData, ModuleCache, Flutter `build/` and `.dart_tool/`).
   - `review`: package caches (npm, Gradle, pub), simulators/emulators, extra SDK versions, AI agent worktrees — verify before clearing.
   - `caution`: `.xcarchive` bundles contain dSYMs required to symbolicate crash reports from shipped builds — warn the user explicitly and never delete blindly.
3. **Never touch protected tool credentials or system stores** (`~/.ssh`, `~/.gnupg`, `~/.android/adbkey`, `~/.npmrc`, `~/.pub-cache/credentials.json`, iCloud/CloudStorage placeholders, `~/Library/Keychains`).
4. **Offer Trash-only review in Disk Reviewer:** After reporting what was found, offer to open the native Disk Reviewer Mac app via `open_disk_reviewer` (or link to the App Store if not installed) so the user can review every item and move only selected items to the Trash.
