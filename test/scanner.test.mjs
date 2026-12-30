import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverEntry = path.resolve(__dirname, "../dist/index.js");

async function createFixtureHome() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "disk-reviewer-mcp-test-"));
  const writeSized = async (rel, bytes) => {
    const full = path.join(root, rel);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, Buffer.alloc(bytes, 0x61));
    return full;
  };

  // Developer junk fixtures across safe, review, and caution tiers
  await writeSized("Library/Developer/Xcode/DerivedData/MyApp-abc/build.dat", 40_000);
  await writeSized("Library/Developer/Xcode/Archives/2026-12-30/MyApp.xcarchive/dSYMs/app.dsym", 25_000);
  await writeSized(".npm/_cacache/index-v5/cache.bin", 15_000);
  await writeSized("Projects/demo_flutter/pubspec.yaml", 64);
  await writeSized("Projects/demo_flutter/build/app.apk", 30_000);
  await writeSized("Projects/demo_repo/.claude/worktrees/feature-x/file.txt", 12_000);

  // Caches & Logs fixtures
  await writeSized("Library/Caches/com.example.tool/data.bin", 20_000);
  await writeSized("Library/Logs/example.log", 5_000);

  // Protected credential store that MUST NEVER be reported
  await writeSized(".ssh/id_ed25519", 50_000);

  // Large file fixture (12 MB, tested with minSizeMB: 10)
  await writeSized("Downloads/archive.iso", 12_000_000);

  return root;
}

function runMcpSession(requests, envOverrides = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [serverEntry], {
      env: { ...process.env, ...envOverrides },
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    const responses = [];

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
      const lines = stdout.split("\n");
      stdout = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          responses.push(JSON.parse(line));
        } catch {
          // ignore non-json
        }
      }
      if (responses.length >= requests.filter((r) => r.id !== undefined).length) {
        child.stdin.end();
      }
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });

    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0 && responses.length === 0) {
        reject(new Error(`Server exited with ${code}: ${stderr}`));
      } else {
        resolve({ responses, stderr });
      }
    });

    for (const req of requests) {
      child.stdin.write(JSON.stringify(req) + "\n");
    }
  });
}

test("MCP server initializes, lists 4 read-only tools and UI resource, and scans fixture home safely", async () => {
  const fixtureHome = await createFixtureHome();
  try {
    const { responses } = await runMcpSession(
      [
        {
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-03-26",
            capabilities: {},
            clientInfo: { name: "test-client", version: "1.0.0" },
          },
        },
        { jsonrpc: "2.0", method: "notifications/initialized" },
        { jsonrpc: "2.0", id: 2, method: "tools/list" },
        { jsonrpc: "2.0", id: 3, method: "resources/list" },
        {
          jsonrpc: "2.0",
          id: 4,
          method: "resources/read",
          params: { uri: "ui://disk-reviewer/report.html" },
        },
        {
          jsonrpc: "2.0",
          id: 5,
          method: "tools/call",
          params: {
            name: "scan_disk_overview",
            arguments: { includeLargeFiles: true, minLargeFileMB: 10 },
          },
        },
        {
          jsonrpc: "2.0",
          id: 6,
          method: "tools/call",
          params: {
            name: "open_disk_reviewer",
            arguments: { section: "large-files", openStoreIfMissing: false },
          },
        },
      ],
      {
        DISK_REVIEWER_HOME: fixtureHome,
        DISK_REVIEWER_CAMPAIGN: "test_campaign",
      }
    );

    const byId = new Map(responses.map((r) => [r.id, r]));

    // 1. Initialize
    const init = byId.get(1);
    assert.equal(init.result.serverInfo.name, "disk-reviewer");

    // 2. Tools list
    const tools = byId.get(2).result.tools;
    assert.equal(tools.length, 4);
    for (const tool of tools) {
      assert.equal(tool.annotations.readOnlyHint, true);
      assert.equal(tool.annotations.destructiveHint, false);
    }

    // 3. Resources list & read
    const resources = byId.get(3).result.resources;
    assert.equal(resources[0].uri, "ui://disk-reviewer/report.html");
    const html = byId.get(4).result.contents[0].text;
    assert.ok(html.includes("<!doctype html>"));
    assert.ok(html.includes("<script>"));
    assert.ok(!html.includes("<!-- __APP_SCRIPT__ -->"));

    // 4. Overview scan results
    const scan = byId.get(5).result;
    assert.equal(scan.isError, false);
    const sc = scan.structuredContent;
    assert.equal(sc.readOnly, true);
    assert.ok(sc.appStoreUrl.includes("ct=test_campaign"));

    const categories = new Set(sc.developerJunkGroups.map((g) => g.category));
    assert.ok(categories.has("derivedData"), "detects DerivedData");
    assert.ok(categories.has("archives"), "detects .xcarchive");
    assert.ok(categories.has("npmCache"), "detects npm cache");
    assert.ok(categories.has("flutterBuilds"), "detects Flutter build/");
    assert.ok(categories.has("agentWorktrees"), "detects AI agent worktrees");

    // Caution tier populated for .xcarchive
    assert.ok(sc.totals.developerJunkByRisk.cautionBytes >= 25_000);

    // Caches & Logs found
    assert.ok(sc.totals.cachesBytes >= 20_000);
    assert.ok(sc.totals.logsBytes >= 5_000);

    // Large file found & protected .ssh skipped
    assert.equal(sc.largeFilesItems.length, 1);
    assert.equal(sc.largeFilesItems[0].name, "archive.iso");
    assert.ok(!JSON.stringify(sc).includes("id_ed25519"), "never reports ~/.ssh");

    // 5. open_disk_reviewer (non-opening dry check)
    const openRes = byId.get(6).result;
    assert.equal(openRes.isError, false);
    assert.equal(openRes.structuredContent.targetSection, "large-files");
    assert.ok(openRes.structuredContent.appStoreUrl.includes("ct=test_campaign"));
  } finally {
    await fs.rm(fixtureHome, { recursive: true, force: true });
  }
});
