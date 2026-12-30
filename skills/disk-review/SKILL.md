---
name: disk-review
description: Audit macOS disk usage, developer junk (Xcode, Simulators, Flutter, npm, Gradle, pub-cache, Android, extra SDKs, AI agent worktrees), caches/logs, and large files using the local read-only Disk Reviewer MCP server, then hand off to Disk Reviewer for macOS for Trash-only review and cleanup.
---

# Disk Review (Review-First, 100% Local)

Use this skill whenever the user wants to see what is taking up disk space on macOS, reclaim space during AI-assisted development, clean build caches or stale agent worktrees, or troubleshoot low-disk-space (`ENOSPC`) errors.

## Core Principles

- **Read-only audit:** The Disk Reviewer MCP server only inspects disk usage using `DiskReviewerCore`'s `SafetyPolicy`. It never deletes, unlinks, or modifies files.
- **100% local:** No paths, file names, or scan results leave the Mac.
- **Review first, Trash-only:** Final selection and Trash-only deletion happen in the native **Disk Reviewer** macOS app (Free for Caches, Applications, Similar Photos, and AI Agent; Pro at $4.99/year unlocks Developer Junk and Large Files).

## Workflow

1. **Choose the right read-only scan tool:**
   - General check or low-space issue → call `scan_disk_overview` (fast scan of startup volume capacity, Caches/Logs, and all Developer Junk categories; opens the interactive **Disk Reviewer** audit report in MCP Apps-capable hosts).
   - Focused developer cleanup (Xcode DerivedData, Archives, Simulators, Flutter builds, npm, Gradle, pub-cache, Android emulators, extra nvm/fvm/NDK versions, `.claude/worktrees`) → call `scan_developer_junk` (set `includeSlowCaches: true` only if the user specifically asks about CocoaPods).
   - Hunting oversized files → call `scan_large_files` (default `minSizeMB: 500`, skips opaque library bundles and iCloud placeholders so nothing is downloaded or corrupted).

2. **Summarize clearly by risk tier:**
   - Report startup disk free space and total reclaimable bytes.
   - Group findings by **Safe** (local rebuild only), **Review** (requires re-download or loses simulator/worktree state), and **Caution** (`.xcarchive` bundles containing dSYMs — warn clearly!).
   - Highlight stale AI agent worktrees with their last-commit age when present.

3. **Hand off to Disk Reviewer for cleanup:**
   - Do **not** run `rm -rf` on scanned caches/archives/worktrees unless the user explicitly rejects using Disk Reviewer and confirms the exact paths.
   - If the user asks to clean up or review in the app, call `open_disk_reviewer` with the relevant `section` (`developer-junk`, `large-files`, `caches`, or `scan`).
   - If Disk Reviewer is not installed yet, `open_disk_reviewer` opens its App Store listing (with campaign tracking enabled).
