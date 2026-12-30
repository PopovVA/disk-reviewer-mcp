# Disk Reviewer MCP — Claude, ChatGPT/Codex, Grok Build & Cursor

**Review-first, 100% local macOS disk audit for developers working with AI.**

Powered by the Apple-notarized Universal macOS binary (`arm64` + `x86_64`) built directly on `DiskReviewerCore`. Zero deletion tools by design — inspect what is eating your SSD across Xcode, Simulators, Flutter, npm, Gradle, pub-cache, Android, extra SDK versions, AI agent worktrees, Caches/Logs, and Large Files, then hand off to **Disk Reviewer for macOS** for Trash-only review and cleanup.

> Looking for **Google Antigravity**? See [PopovVA/disk-reviewer-antigravity-plugin](https://github.com/PopovVA/disk-reviewer-antigravity-plugin).

---

## Install

### Claude Desktop (1-Click `.mcpb` Bundle)
1. Download **`disk-reviewer-1.0.0.mcpb`** from the [latest GitHub Release](https://github.com/PopovVA/disk-reviewer-mcp/releases/latest).
2. Double-click the `.mcpb` file to install it in **Claude Desktop** (includes the interactive MCP App report UI with Light/Dark mode and iPhone/Android QR codes).

### Claude Code
```bash
# Add the Disk Reviewer marketplace and install the plugin
claude plugin marketplace add PopovVA/disk-reviewer-mcp
claude plugin install disk-reviewer@disk-reviewer-marketplace
```
Or inside Claude Code:
```text
/plugin marketplace add PopovVA/disk-reviewer-mcp
/plugin install disk-reviewer@disk-reviewer-marketplace
```
Then invoke `/disk-review` or ask *"Audit my Mac's disk space"*.

### OpenAI Codex CLI & ChatGPT Desktop
```bash
git clone https://github.com/PopovVA/disk-reviewer-mcp.git ~/.disk-reviewer-mcp
codex mcp add disk-reviewer --env DISK_REVIEWER_CAMPAIGN=codex_plugin -- "$HOME/.disk-reviewer-mcp/scripts/disk-reviewer-mcp"
```
This repository also ships `.codex-plugin/plugin.json` (Agent Plugins 1.0 schema) for local Codex / ChatGPT Desktop plugin loading.

### Grok Build / CLI
```bash
git clone https://github.com/PopovVA/disk-reviewer-mcp.git ~/.disk-reviewer-mcp
grok mcp add --transport stdio disk-reviewer --env DISK_REVIEWER_CAMPAIGN=grok_plugin -- "$HOME/.disk-reviewer-mcp/scripts/disk-reviewer-mcp"
```

### Cursor
Add to `~/.cursor/mcp.json`:
```json
{
  "mcpServers": {
    "disk-reviewer": {
      "command": "/Users/YOUR_USERNAME/.disk-reviewer-mcp/scripts/disk-reviewer-mcp",
      "args": [],
      "env": {
        "DISK_REVIEWER_CAMPAIGN": "cursor_plugin"
      }
    }
  }
}
```

---

## MCP Tools (Strictly Read-Only)

| Tool | Description |
| :--- | :--- |
| `scan_disk_overview` | Startup volume capacity + Home Caches/Logs + all Developer Junk categories + interactive MCP App UI (`ui://disk-reviewer/report.html`). |
| `scan_developer_junk` | Detailed audit of Xcode (`DerivedData`, `ModuleCache`, `.xcarchive` with dSYM caution, `DeviceSupport`, `Products`, `Simulators`), `npm`/`npx`, `Gradle`, `pub-cache`, Android system images & AVDs, Flutter builds (`build/`, `.dart_tool/`), extra `nvm`/`fvm`/NDK versions, AI agent worktrees (`.claude/worktrees`), and optional CocoaPods specs repos. |
| `scan_large_files` | Bounded Home walk for regular files ≥ 500 MB (skips symlinks, protected system stores, opaque library packages, and iCloud placeholders). |
| `open_disk_reviewer` | Deep-links into the installed **Disk Reviewer** macOS app (`diskreviewer://section/<section>`) or opens the App Store listing if not installed. |

---

## Privacy, Security & Pricing

- **Signed & Apple Notarized:** `scripts/disk-reviewer-mcp` is a Universal macOS binary (`arm64` + `x86_64`) signed with `Developer ID Application: Apis Systems LLC (C657Z7H57C)` and notarized by Apple.
- **100% local:** Zero network calls from the scanner. No file names, paths, sizes, or scan results ever leave your Mac.
- **Review first, Trash-only:** This MCP server contains no deletion tools. Cleanup happens in **Disk Reviewer** ([App Store — Mac & iPhone](https://apps.apple.com/app/apple-store/id6793253430?pt=129201965&ct=mcp_plugin&mt=8)):
  - **Free:** Smart Scan (Caches & Logs), Applications, Similar Photos, and AI Agent.
  - **Pro ($4.99/year, universal Mac + iPhone):** Developer Junk and Large Files.

---

## Requirements & Support

- macOS 13.0 (Ventura) or newer (`arm64` Apple Silicon or `x86_64` Intel)
- Support: [support@apissystems.dev](mailto:support@apissystems.dev) · [apissystems.dev/support](https://apissystems.dev/support) · [Privacy Policy](https://apissystems.dev/privacy)

## Glama MCP Directory

Disk Reviewer MCP is listed on the [Glama MCP Server Directory](https://glama.ai/mcp/servers/PopovVA/disk-reviewer-mcp) where you can browse its tool definitions, inspect its quality score, and test it with [MCP Inspector](https://glama.ai/mcp/inspector).

## License

This MCP plugin distribution repository (manifests, skill, rules, launcher script, and interactive report UI) is licensed under the [MIT License](LICENSE). The **Disk Reviewer** macOS and iOS apps (`id6793253430`) and `DiskReviewerCore` remain proprietary software of Apis Systems LLC.
