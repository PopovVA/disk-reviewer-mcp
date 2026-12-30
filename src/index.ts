import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ErrorCode,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  McpError,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getAppStoreURL, openDiskReviewer } from "./launcher.js";
import { ScannerService } from "./scanner.js";

export const SERVER_NAME = "disk-reviewer";
export const SERVER_VERSION = "1.1.0";
export const UI_RESOURCE_URI = "ui://disk-reviewer/report.html";
export const UI_MIME_TYPE = "text/html;profile=mcp-app";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadUIHtml(): string {
  const envPath = process.env.DISK_REVIEWER_UI_HTML;
  const candidates = [
    ...(envPath ? [envPath] : []),
    path.resolve(__dirname, "../assets/report.html"),
    path.resolve(__dirname, "./assets/report.html"),
  ];
  for (const candidate of candidates) {
    try {
      const html = readFileSync(candidate, "utf8");
      if (html.trim().length > 0) return html;
    } catch {
      // Try next candidate path.
    }
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Disk Reviewer</title></head><body style="font-family:-apple-system,sans-serif;padding:24px;"><h2>Disk Reviewer Audit</h2><p>UI bundle missing (assets/report.html). Run <code>npm run build</code>.</p></body></html>`;
}

export function createDiskReviewerServer(homeDir?: string): Server {
  const scanner = new ScannerService(homeDir);

  const server = new Server(
    {
      name: SERVER_NAME,
      version: SERVER_VERSION,
    },
    {
      capabilities: {
        tools: { listChanged: false },
        resources: { listChanged: false, subscribe: false },
      },
    }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: "scan_disk_overview",
        title: "Disk Reviewer Audit",
        description:
          "Read-only local scan of macOS Home Caches/Logs and Developer Junk (Xcode DerivedData, Simulators, Archives, npm, Gradle, pub-cache, Android, Flutter builds, extra SDK versions, AI agent worktrees) plus startup volume free space. Never deletes files.",
        inputSchema: {
          type: "object",
          properties: {
            includeLargeFiles: {
              type: "boolean",
              description:
                "Also walk Home for large regular files (default false for fast scans).",
            },
            includeSlowCaches: {
              type: "boolean",
              description:
                "Include CocoaPods specs repos (can take ~10+ seconds on Macs with CocoaPods).",
            },
            minLargeFileMB: {
              type: "integer",
              description:
                "Minimum size in decimal MB when includeLargeFiles is true (default 500).",
            },
            largeFileLimit: {
              type: "integer",
              description:
                "Maximum number of large files to return (default 40).",
            },
          },
        },
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
        _meta: {
          ui: { resourceUri: UI_RESOURCE_URI },
          "com.google.antigravity/ui": {
            entrypoints: [{ type: "aux_pane", title: "Disk Reviewer" }],
          },
        },
      },
      {
        name: "scan_developer_junk",
        title: "Scan Developer Junk",
        description:
          "Read-only scan of macOS developer build detritus and AI coding agent worktrees with safe/review/caution risk classification. Never modifies or deletes files.",
        inputSchema: {
          type: "object",
          properties: {
            includeSlowCaches: {
              type: "boolean",
              description:
                "Include CocoaPods specs repositories (default false).",
            },
            categories: {
              type: "array",
              items: { type: "string" },
              description:
                "Optional filter: derivedData, moduleCache, archives, deviceSupport, simulators, products, npmCache, gradleCache, pubCache, androidSystemImages, androidEmulators, cocoaPodsCache, agentWorktrees, extraSDKVersions, flutterBuilds.",
            },
          },
        },
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
        _meta: {
          ui: { resourceUri: UI_RESOURCE_URI },
        },
      },
      {
        name: "scan_large_files",
        title: "Scan Large Files",
        description:
          "Read-only bounded Home scan for large regular files (skips symlinks, protected system stores, opaque library packages, and cloud placeholders). Never deletes files.",
        inputSchema: {
          type: "object",
          properties: {
            minSizeMB: {
              type: "integer",
              description: "Minimum file size in decimal MB (default 500).",
            },
            limit: {
              type: "integer",
              description:
                "Maximum number of files to return (default 50, max 200).",
            },
          },
        },
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
        _meta: {
          ui: { resourceUri: UI_RESOURCE_URI },
        },
      },
      {
        name: "open_disk_reviewer",
        title: "Open Disk Reviewer",
        description:
          "Opens Disk Reviewer for macOS directly at the requested section (if installed) so the user can review and move chosen items to the Trash safely, or opens the Mac App Store listing if not installed yet.",
        inputSchema: {
          type: "object",
          properties: {
            section: {
              type: "string",
              enum: [
                "developer-junk",
                "large-files",
                "scan",
                "caches",
                "apps",
                "photos",
              ],
              description:
                "Target section to open in Disk Reviewer (default developer-junk).",
            },
            openStoreIfMissing: {
              type: "boolean",
              description:
                "Open the Mac App Store listing when Disk Reviewer is not installed (default true).",
            },
          },
        },
        annotations: {
          readOnlyHint: true,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: false,
        },
      },
    ],
  }));

  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: [
      {
        uri: UI_RESOURCE_URI,
        name: "Disk Reviewer Audit Report",
        description:
          "Interactive read-only disk audit UI with safe/review/caution risk tiers and deep links into Disk Reviewer for macOS.",
        mimeType: UI_MIME_TYPE,
        _meta: {
          ui: { prefersBorder: false },
        },
      },
    ],
  }));

  server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
    if (request.params.uri !== UI_RESOURCE_URI) {
      throw new McpError(
        ErrorCode.InvalidParams,
        `Unknown resource URI: ${request.params.uri}`
      );
    }
    return {
      contents: [
        {
          uri: UI_RESOURCE_URI,
          mimeType: UI_MIME_TYPE,
          text: loadUIHtml(),
          _meta: {
            ui: { prefersBorder: false },
          },
        },
      ],
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const name = request.params.name;
    const args = (request.params.arguments ?? {}) as Record<string, unknown>;

    switch (name) {
      case "scan_disk_overview": {
        const audit = await scanner.scanOverview({
          includeLargeFiles:
            typeof args.includeLargeFiles === "boolean"
              ? args.includeLargeFiles
              : false,
          includeSlowCaches:
            typeof args.includeSlowCaches === "boolean"
              ? args.includeSlowCaches
              : false,
          minLargeFileMB:
            typeof args.minLargeFileMB === "number"
              ? args.minLargeFileMB
              : 500,
          largeFileLimit:
            typeof args.largeFileLimit === "number" ? args.largeFileLimit : 40,
        });
        return {
          content: [{ type: "text", text: audit.markdown }],
          structuredContent: audit.structured,
          isError: false,
        };
      }

      case "scan_developer_junk": {
        const audit = await scanner.scanDeveloperJunk({
          includeSlowCaches:
            typeof args.includeSlowCaches === "boolean"
              ? args.includeSlowCaches
              : false,
          categories: Array.isArray(args.categories)
            ? args.categories.filter((c): c is string => typeof c === "string")
            : undefined,
        });
        return {
          content: [{ type: "text", text: audit.markdown }],
          structuredContent: audit.structured,
          isError: false,
        };
      }

      case "scan_large_files": {
        const audit = await scanner.scanLargeFiles({
          minSizeMB:
            typeof args.minSizeMB === "number" ? args.minSizeMB : 500,
          limit: typeof args.limit === "number" ? args.limit : 50,
        });
        return {
          content: [{ type: "text", text: audit.markdown }],
          structuredContent: audit.structured,
          isError: false,
        };
      }

      case "open_disk_reviewer": {
        const section =
          typeof args.section === "string" ? args.section : undefined;
        const openStore =
          typeof args.openStoreIfMissing === "boolean"
            ? args.openStoreIfMissing
            : true;
        const outcome = await openDiskReviewer(section, openStore);
        return {
          content: [{ type: "text", text: outcome.message }],
          structuredContent: {
            appInstalled: outcome.appInstalled,
            action: outcome.action,
            targetSection: outcome.targetSection,
            openedUrl: outcome.openedURL,
            appStoreUrl: getAppStoreURL(),
            fallbackUsed: outcome.fallbackUsed,
          },
          isError: false,
        };
      }

      default:
        throw new McpError(ErrorCode.InvalidParams, `Unknown tool: ${name}`);
    }
  });

  return server;
}

async function main() {
  const server = createDiskReviewerServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  process.stderr.write(
    `[disk-reviewer-mcp] fatal: ${err instanceof Error ? err.stack ?? err.message : String(err)}\n`
  );
  process.exit(1);
});
