# Disk Reviewer MCP Server

**Open-source (MIT), strictly read-only, 100% local macOS disk audit MCP server for developers working with AI.**

Built in TypeScript on the official [`@modelcontextprotocol/sdk`](https://github.com/modelcontextprotocol/typescript-sdk) with an interactive MCP Apps report UI (`ui://disk-reviewer/report.html`). Zero deletion tools by design — inspect what is eating your SSD across Xcode, Simulators, Flutter, npm, Gradle, pub-cache, Android, extra SDK versions, AI coding agent worktrees, Caches/Logs, and Large Files, then optionally open **Disk Reviewer for macOS** for visual, Trash-only review and cleanup.

> Looking for the native **Google Antigravity** plugin? See [PopovVA/disk-reviewer-antigravity-plugin](https://github.com/PopovVA/disk-reviewer-antigravity-plugin).

---

## Architecture (100% Open-Source Server)

All server, scanner, safety policy, launcher, and interactive report UI source code lives directly in this repository:

- `src/index.ts` — Stdio MCP server (`@modelcontextprotocol/sdk`) exposing 4 read-only tools + the `ui://disk-reviewer/report.html` MCP App resource.
- `src/scanner.ts` — Bounded, strictly read-only scanner for startup volume capacity, `~/Library/Caches`, `~/Library/Logs`, 15 developer junk categories, and large files.
- `src/safety.ts` — Safety policy skipping symlinks, protected credential/system stores (`~/.ssh`, `~/.gnupg`, `~/.android/adbkey`, `~/.npmrc`, `~/.pub-cache/credentials.json`, `~/Library/Keychains`, `~/Library/CloudStorage`, `~/Library/Mobile Documents`, `.Trash`), opaque bundles (`.app`, `.photoslibrary`, etc.), and cloud-only dataless placeholders.
- `src/launcher.ts` — Optional macOS handoff via `diskreviewer://section/<section>` deep link or Mac App Store fallback.
- `ui/src/` — Interactive MCP App HTML/TypeScript report UI (`@modelcontextprotocol/ext-apps`).
- `Dockerfile` — Reproducible container build from source for MCP Inspector and CI verification.

---

## Build & Run from Source

Requires **Node.js 20+**.

```bash
git clone https://github.com/PopovVA/disk-reviewer-mcp.git
cd disk-reviewer-mcp
npm install
npm run build
npm test
npm start
```

---

## Install in AI Clients

### Claude Desktop (1-Click `.mcpb` Bundle)
1. Download **`disk-reviewer-1.1.0.mcpb`** from the [latest GitHub Release](https://github.com/PopovVA/disk-reviewer-mcp/releases/latest).
2. Double-click the `.mcpb` file to install it in **Claude Desktop** (includes the interactive MCP App report UI with Light/Dark mode).

### Claude Code
```bash
claude plugin marketplace add PopovVA/disk-reviewer-mcp
claude plugin install disk-reviewer@disk-reviewer-marketplace
```
Then invoke `/disk-review` or ask *"Audit my Mac's disk space"*.

### OpenAI Codex CLI & ChatGPT Desktop
```bash
git clone https://github.com/PopovVA/disk-reviewer-mcp.git ~/.disk-reviewer-mcp
codex mcp add disk-reviewer --env DISK_REVIEWER_CAMPAIGN=codex_plugin -- node "$HOME/.disk-reviewer-mcp/dist/index.js"
```
This repository also ships `.codex-plugin/plugin.json` (Agent Plugins 1.0 schema) for local Codex / ChatGPT Desktop plugin loading.

### Grok Build / CLI
```bash
git clone https://github.com/PopovVA/disk-reviewer-mcp.git ~/.disk-reviewer-mcp
grok mcp add --transport stdio disk-reviewer --env DISK_REVIEWER_CAMPAIGN=grok_plugin -- node "$HOME/.disk-reviewer-mcp/dist/index.js"
```

### Cursor
Add to `~/.cursor/mcp.json`:
```json
{
  "mcpServers": {
    "disk-reviewer": {
      "command": "node",
      "args": ["/Users/YOUR_USERNAME/.disk-reviewer-mcp/dist/index.js"],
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
| `scan_developer_junk` | Detailed audit of Xcode (`DerivedData`, `ModuleCache`, `.xcarchive` with dSYM caution, `DeviceSupport`, `Products`, `Simulators`), `npm`/`npx`, `Gradle`, `pub-cache`, Android system images & AVDs, Flutter builds (`build/`, `.dart_tool/`), extra `nvm`/`fvm`/NDK versions, AI agent worktrees (`.claude/worktrees`, `.codex/worktrees`), and optional CocoaPods specs repos. |
| `scan_large_files` | Bounded Home walk for regular files ≥ 500 MB (skips symlinks, protected system stores, opaque library packages, and cloud placeholders). |
| `open_disk_reviewer` | Deep-links into the optional **Disk Reviewer** macOS app (`diskreviewer://section/<section>`) or opens its App Store listing if not installed. |

---

## Privacy, Security & Optional Companion App

- **100% local & read-only:** Zero network calls from the scanner. No file names, paths, sizes, or scan results ever leave your machine. No deletion or file-mutation APIs exist in the MCP server.
- **Optional GUI companion app:** If you prefer visual Trash-only cleanup after reviewing the audit, **Disk Reviewer** is available on the [Mac & iPhone App Store](https://apps.apple.com/app/apple-store/id6793253430?pt=129201965&ct=mcp_plugin&mt=8) (Free for Smart Scan Caches/Logs, Applications, Similar Photos, and AI Agent; Pro at $4.99/year unlocks Developer Junk & Large Files).

---

## Requirements & Support

- Node.js 20+ (designed for macOS 13+; runs in Linux containers for MCP Inspector / schema verification)
- Support: [support@apissystems.dev](mailto:support@apissystems.dev) · [apissystems.dev/support](https://apissystems.dev/support) · [Privacy Policy](https://apissystems.dev/privacy)

## Glama MCP Directory

Disk Reviewer MCP is submitted to the [Glama MCP Server Directory](https://glama.ai/mcp/servers/PopovVA/disk-reviewer-mcp) where you can browse its tool definitions, inspect its quality score, and test it with [MCP Inspector](https://glama.ai/mcp/inspector).

## License

MIT License — see [LICENSE](LICENSE).
