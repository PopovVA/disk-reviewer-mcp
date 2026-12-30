import { execFile } from "node:child_process";
import type { Dirent } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { formatBytes, formatRelativeDate, tildePath } from "./format.js";
import {
  deepLinkURL,
  getAppStoreURL,
  isAppInstalled,
  WEBSITE_URL,
} from "./launcher.js";
import { SafetyPolicy } from "./safety.js";

const execFileAsync = promisify(execFile);

export type RiskLevel = "safe" | "review" | "caution";

export type DeveloperJunkCategory =
  | "derivedData"
  | "moduleCache"
  | "archives"
  | "deviceSupport"
  | "simulators"
  | "products"
  | "npmCache"
  | "gradleCache"
  | "pubCache"
  | "androidSystemImages"
  | "androidEmulators"
  | "cocoaPodsCache"
  | "agentWorktrees"
  | "extraSDKVersions"
  | "flutterBuilds";

export interface CategoryMeta {
  title: string;
  note: string;
  risk: RiskLevel;
}

export const CATEGORY_META: Record<DeveloperJunkCategory, CategoryMeta> = {
  derivedData: {
    title: "Xcode DerivedData",
    note: "Rebuilt locally on next Xcode build.",
    risk: "safe",
  },
  moduleCache: {
    title: "Xcode Module Cache",
    note: "Rebuilt locally on next compile.",
    risk: "safe",
  },
  archives: {
    title: "Xcode Archives (.xcarchive)",
    note: "Caution: contains dSYMs for crash symbolication of shipped builds.",
    risk: "caution",
  },
  deviceSupport: {
    title: "Device Support Symbols",
    note: "Re-extracted when connecting a device.",
    risk: "review",
  },
  simulators: {
    title: "iOS / macOS Simulators",
    note: "Removes simulator devices and their app data.",
    risk: "review",
  },
  products: {
    title: "Xcode Products",
    note: "Rebuilt locally on next build.",
    risk: "safe",
  },
  npmCache: {
    title: "npm / npx Cache",
    note: "Re-downloaded from registry on next install.",
    risk: "review",
  },
  gradleCache: {
    title: "Gradle Caches",
    note: "Re-downloaded on next Gradle build.",
    risk: "review",
  },
  pubCache: {
    title: "Dart / Flutter Pub Cache",
    note: "Re-downloaded on next pub get.",
    risk: "review",
  },
  androidSystemImages: {
    title: "Android System Images",
    note: "Re-downloaded via Android SDK Manager.",
    risk: "review",
  },
  androidEmulators: {
    title: "Android Emulators (AVD)",
    note: "Removes emulator images and saved state.",
    risk: "review",
  },
  cocoaPodsCache: {
    title: "CocoaPods Specs Repos",
    note: "Re-cloned on next pod repo update.",
    risk: "review",
  },
  agentWorktrees: {
    title: "AI Agent Worktrees",
    note: "Git worktrees created by coding agents.",
    risk: "review",
  },
  extraSDKVersions: {
    title: "Extra SDK Versions",
    note: "Additional nvm / fvm / NDK versions not currently active.",
    risk: "review",
  },
  flutterBuilds: {
    title: "Flutter Build Output",
    note: "build/ and .dart_tool/ rebuilt locally by flutter build.",
    risk: "safe",
  },
};

export interface ScannedItem {
  name: string;
  fullPath: string;
  sizeBytes: number;
  category: string;
  risk: RiskLevel;
  lastCommitDate?: Date;
}

export interface AuditOutput {
  markdown: string;
  structured: Record<string, unknown>;
}

const PROJECT_WALK_PRUNED_DIRS = new Set([
  ".git",
  "node_modules",
  ".cocoapods",
  ".cargo",
  ".rustup",
  ".npm",
  ".gradle",
  ".pub-cache",
  ".android",
  ".docker",
  ".colima",
  ".orbstack",
  ".local",
  ".Trash",
  ".cache",
  "Library",
  "Applications",
  "Pictures",
  "Movies",
  "Music",
  "target",
  "Pods",
  "DerivedData",
  ".build",
  "__pycache__",
  ".venv",
  "venv",
]);

const LARGE_FILE_PRUNED_DIRS = new Set([
  ".cocoapods",
  ".cargo",
  ".rustup",
  ".npm",
  ".gradle",
  ".pub-cache",
  "node_modules",
  ".Trash",
]);

async function safeReaddir(dirPath: string): Promise<Dirent[]> {
  try {
    return await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }
}

async function computePathSize(
  targetPath: string,
  safety: SafetyPolicy,
  deadlineMs: number,
  seenInodes: Set<string> = new Set()
): Promise<number> {
  if (Date.now() >= deadlineMs) return 0;
  if (safety.isProtected(targetPath)) return 0;

  let stat;
  try {
    stat = await fs.lstat(targetPath);
  } catch {
    return 0;
  }

  if (stat.isSymbolicLink()) return 0;

  if (stat.isFile()) {
    if (safety.isDatalessPlaceholder(stat)) return 0;
    const inodeKey = `${stat.dev}:${stat.ino}`;
    if (stat.nlink > 1) {
      if (seenInodes.has(inodeKey)) return 0;
      seenInodes.add(inodeKey);
    }
    return stat.size;
  }

  if (!stat.isDirectory()) return 0;

  let total = 0;
  const entries = await safeReaddir(targetPath);
  for (const entry of entries) {
    if (Date.now() >= deadlineMs) break;
    if (entry.isSymbolicLink()) continue;
    const child = path.join(targetPath, entry.name);
    if (entry.isFile()) {
      try {
        const st = await fs.lstat(child);
        if (!st.isSymbolicLink() && !safety.isDatalessPlaceholder(st)) {
          if (st.nlink > 1) {
            const key = `${st.dev}:${st.ino}`;
            if (!seenInodes.has(key)) {
              seenInodes.add(key);
              total += st.size;
            }
          } else {
            total += st.size;
          }
        }
      } catch {
        // Ignore transient or unreadable files.
      }
    } else if (entry.isDirectory()) {
      total += await computePathSize(child, safety, deadlineMs, seenInodes);
    }
  }
  return total;
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.lstat(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function readGitLastCommitDate(dirPath: string): Promise<Date | undefined> {
  try {
    const { stdout } = await execFileAsync(
      "git",
      ["-C", dirPath, "log", "-1", "--format=%cI"],
      { timeout: 1500 }
    );
    const trimmed = stdout.trim();
    if (trimmed) {
      const parsed = new Date(trimmed);
      if (!Number.isNaN(parsed.getTime())) return parsed;
    }
  } catch {
    // Fall back to filesystem mtime if git is unavailable or worktree metadata is detached.
  }
  try {
    const st = await fs.lstat(dirPath);
    return st.mtime;
  } catch {
    return undefined;
  }
}

function compareSemverDesc(a: string, b: string): number {
  const clean = (v: string) =>
    v
      .replace(/^v/i, "")
      .split(/[^0-9]+/)
      .filter(Boolean)
      .map((n) => Number.parseInt(n, 10));
  const pa = clean(a);
  const pb = clean(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pb[i] ?? 0) - (pa[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return b.localeCompare(a);
}

export class ScannerService {
  readonly home: string;
  private readonly safety: SafetyPolicy;

  constructor(homeDir?: string) {
    const envHome = process.env.DISK_REVIEWER_HOME;
    this.home = path.resolve(
      homeDir ?? (envHome && envHome.length > 0 ? envHome : os.homedir())
    );
    this.safety = new SafetyPolicy(this.home);
  }

  async scanOverview(options: {
    includeLargeFiles?: boolean;
    includeSlowCaches?: boolean;
    minLargeFileMB?: number;
    largeFileLimit?: number;
  } = {}): Promise<AuditOutput> {
    const includeLargeFiles = options.includeLargeFiles ?? false;
    const includeSlowCaches = options.includeSlowCaches ?? false;
    const minLargeFileMB = Math.max(10, options.minLargeFileMB ?? 500);
    const largeFileLimit = Math.max(1, Math.min(200, options.largeFileLimit ?? 40));

    const [{ caches, logs }, devJunkItems] = await Promise.all([
      this.scanCachesAndLogs(8_000),
      this.scanAllDeveloperJunk(includeSlowCaches),
    ]);

    let largeFiles: ScannedItem[] = [];
    let largeFilesPartial = false;
    if (includeLargeFiles) {
      const result = await this.walkLargeFiles(minLargeFileMB, 25_000);
      largeFiles = result.items;
      largeFilesPartial = result.partial;
    }

    return this.buildPayload({
      activeTab: "developer-junk",
      cachesItems: caches,
      logsItems: logs,
      devJunkItems,
      largeFiles,
      cachesScanned: true,
      devJunkScanned: true,
      largeFilesScanned: includeLargeFiles,
      largeFilesPartial,
      largeFileLimit,
      minLargeFileMB,
      includeSlowCaches,
    });
  }

  async scanDeveloperJunk(options: {
    includeSlowCaches?: boolean;
    categories?: string[];
  } = {}): Promise<AuditOutput> {
    const includeSlowCaches = options.includeSlowCaches ?? false;
    let items = await this.scanAllDeveloperJunk(includeSlowCaches);

    if (options.categories && options.categories.length > 0) {
      const allowed = new Set(options.categories.map((c) => c.toLowerCase()));
      items = items.filter((item) => allowed.has(item.category.toLowerCase()));
    }

    return this.buildPayload({
      activeTab: "developer-junk",
      cachesItems: [],
      logsItems: [],
      devJunkItems: items,
      largeFiles: [],
      cachesScanned: false,
      devJunkScanned: true,
      largeFilesScanned: false,
      largeFilesPartial: false,
      largeFileLimit: 50,
      minLargeFileMB: 500,
      includeSlowCaches,
    });
  }

  async scanLargeFiles(options: {
    minSizeMB?: number;
    limit?: number;
  } = {}): Promise<AuditOutput> {
    const minSizeMB = Math.max(10, options.minSizeMB ?? 500);
    const limit = Math.max(1, Math.min(200, options.limit ?? 50));
    const { items, partial } = await this.walkLargeFiles(minSizeMB, 25_000);

    return this.buildPayload({
      activeTab: "large-files",
      cachesItems: [],
      logsItems: [],
      devJunkItems: [],
      largeFiles: items,
      cachesScanned: false,
      devJunkScanned: false,
      largeFilesScanned: true,
      largeFilesPartial: partial,
      largeFileLimit: limit,
      minLargeFileMB: minSizeMB,
      includeSlowCaches: false,
    });
  }

  private async scanCachesAndLogs(
    budgetMs: number
  ): Promise<{ caches: ScannedItem[]; logs: ScannedItem[] }> {
    const deadline = Date.now() + budgetMs;
    const scanDir = async (
      relDir: string,
      category: "caches" | "logs"
    ): Promise<ScannedItem[]> => {
      const dir = path.join(this.home, relDir);
      const entries = await safeReaddir(dir);
      const out: ScannedItem[] = [];
      for (const entry of entries) {
        if (Date.now() >= deadline) break;
        if (entry.isSymbolicLink()) continue;
        const fullPath = path.join(dir, entry.name);
        if (this.safety.isProtected(fullPath)) continue;
        const sizeBytes = await computePathSize(fullPath, this.safety, deadline);
        if (sizeBytes > 0) {
          out.push({
            name: entry.name,
            fullPath,
            sizeBytes,
            category,
            risk: "safe",
          });
        }
      }
      return out.sort((a, b) => b.sizeBytes - a.sizeBytes);
    };

    const [caches, logs] = await Promise.all([
      scanDir("Library/Caches", "caches"),
      scanDir("Library/Logs", "logs"),
    ]);
    return { caches, logs };
  }

  private async scanAllDeveloperJunk(
    includeSlowCaches: boolean
  ): Promise<ScannedItem[]> {
    const [fixed, sdks, projectItems] = await Promise.all([
      this.scanFixedDeveloperJunk(includeSlowCaches, 20_000),
      this.scanExtraSDKVersions(10_000),
      this.scanProjectTrees(8_000),
    ]);

    return [...fixed, ...sdks, ...projectItems].sort((a, b) => {
      if (b.sizeBytes !== a.sizeBytes) return b.sizeBytes - a.sizeBytes;
      return a.name.localeCompare(b.name);
    });
  }

  private async scanFixedDeveloperJunk(
    includeSlowCaches: boolean,
    budgetMs: number
  ): Promise<ScannedItem[]> {
    const deadline = Date.now() + budgetMs;
    const results: ScannedItem[] = [];

    const addChildEntries = async (
      relParent: string,
      category: DeveloperJunkCategory,
      filter?: (entry: Dirent) => boolean
    ) => {
      if (Date.now() >= deadline) return;
      const parent = path.join(this.home, relParent);
      const entries = await safeReaddir(parent);
      const meta = CATEGORY_META[category];
      for (const entry of entries) {
        if (Date.now() >= deadline) break;
        if (entry.isSymbolicLink()) continue;
        if (filter && !filter(entry)) continue;
        const fullPath = path.join(parent, entry.name);
        if (this.safety.isProtected(fullPath)) continue;
        const sizeBytes = await computePathSize(fullPath, this.safety, deadline);
        if (sizeBytes > 0) {
          results.push({
            name: entry.name,
            fullPath,
            sizeBytes,
            category,
            risk: meta.risk,
          });
        }
      }
    };

    const addSinglePath = async (
      relPath: string,
      displayName: string,
      category: DeveloperJunkCategory
    ) => {
      if (Date.now() >= deadline) return;
      const fullPath = path.join(this.home, relPath);
      if (this.safety.isProtected(fullPath) || !(await pathExists(fullPath))) {
        return;
      }
      const sizeBytes = await computePathSize(fullPath, this.safety, deadline);
      if (sizeBytes > 0) {
        results.push({
          name: displayName,
          fullPath,
          sizeBytes,
          category,
          risk: CATEGORY_META[category].risk,
        });
      }
    };

    // Xcode DerivedData (excluding ModuleCache.noindex which is categorized separately)
    await addChildEntries(
      "Library/Developer/Xcode/DerivedData",
      "derivedData",
      (e) => e.name !== "ModuleCache.noindex"
    );

    // Xcode Module Cache
    await addSinglePath(
      "Library/Developer/Xcode/DerivedData/ModuleCache.noindex",
      "ModuleCache.noindex",
      "moduleCache"
    );
    await addSinglePath(
      "Library/Developer/Xcode/ModuleCache.noindex",
      "Xcode ModuleCache.noindex",
      "moduleCache"
    );

    // Xcode Archives (.xcarchive — nested under YYYY-MM-DD date folders)
    const archivesRoot = path.join(this.home, "Library/Developer/Xcode/Archives");
    const dateDirs = await safeReaddir(archivesRoot);
    for (const dateDir of dateDirs) {
      if (Date.now() >= deadline) break;
      if (!dateDir.isDirectory() || dateDir.isSymbolicLink()) continue;
      const rel = path.join("Library/Developer/Xcode/Archives", dateDir.name);
      await addChildEntries(rel, "archives", (e) =>
        e.name.endsWith(".xcarchive")
      );
    }

    // Xcode Device Support
    for (const supportDir of [
      "Library/Developer/Xcode/iOS DeviceSupport",
      "Library/Developer/Xcode/watchOS DeviceSupport",
      "Library/Developer/Xcode/tvOS DeviceSupport",
      "Library/Developer/Xcode/visionOS DeviceSupport",
    ]) {
      await addChildEntries(supportDir, "deviceSupport");
    }

    // Xcode Products
    await addChildEntries("Library/Developer/Xcode/Products", "products");

    // CoreSimulator Devices & Caches
    await addChildEntries("Library/Developer/CoreSimulator/Devices", "simulators");
    await addChildEntries("Library/Developer/CoreSimulator/Caches", "simulators");

    // npm / npx caches
    await addSinglePath(".npm/_cacache", "npm _cacache", "npmCache");
    await addSinglePath(".npm/_npx", "npx cache", "npmCache");

    // Gradle caches
    await addSinglePath(".gradle/caches", "Gradle caches", "gradleCache");
    await addSinglePath(".gradle/wrapper/dists", "Gradle wrapper dists", "gradleCache");

    // Dart / Flutter pub-cache
    await addSinglePath(".pub-cache", "Dart / Flutter pub-cache", "pubCache");

    // Android System Images & AVD Emulators
    await addChildEntries(
      "Library/Android/sdk/system-images",
      "androidSystemImages"
    );
    await addChildEntries(".android/avd", "androidEmulators", (e) =>
      e.name.endsWith(".avd")
    );

    // Optional slow CocoaPods specs repos
    if (includeSlowCaches) {
      await addChildEntries(".cocoapods/repos", "cocoaPodsCache");
      await addSinglePath(
        "Library/Caches/CocoaPods",
        "CocoaPods Cache",
        "cocoaPodsCache"
      );
    }

    return results;
  }

  private async scanExtraSDKVersions(budgetMs: number): Promise<ScannedItem[]> {
    const deadline = Date.now() + budgetMs;
    const out: ScannedItem[] = [];

    const versionRoots: Array<{ rel: string; label: string }> = [
      { rel: ".nvm/versions/node", label: "Node" },
      { rel: "fvm/versions", label: "Flutter" },
      { rel: "Library/Android/sdk/ndk", label: "Android NDK" },
    ];

    for (const root of versionRoots) {
      if (Date.now() >= deadline) break;
      const fullRoot = path.join(this.home, root.rel);
      const entries = (await safeReaddir(fullRoot)).filter(
        (e) => e.isDirectory() && !e.isSymbolicLink() && !e.name.startsWith(".")
      );
      if (entries.length <= 1) continue;

      // Keep the newest version; report older installed versions as reviewable.
      const sortedNames = entries.map((e) => e.name).sort(compareSemverDesc);
      for (const name of sortedNames.slice(1)) {
        if (Date.now() >= deadline) break;
        const fullPath = path.join(fullRoot, name);
        const sizeBytes = await computePathSize(fullPath, this.safety, deadline);
        if (sizeBytes > 0) {
          out.push({
            name: `${root.label} ${name}`,
            fullPath,
            sizeBytes,
            category: "extraSDKVersions",
            risk: "review",
          });
        }
      }
    }

    return out;
  }

  private async scanProjectTrees(budgetMs: number): Promise<ScannedItem[]> {
    const deadline = Date.now() + budgetMs;
    const out: ScannedItem[] = [];
    const maxDepth = 5;

    const walk = async (dirPath: string, depth: number) => {
      if (depth > maxDepth || Date.now() >= deadline) return;
      if (this.safety.isProtected(dirPath) || this.safety.isOpaqueBundle(dirPath)) {
        return;
      }

      const entries = await safeReaddir(dirPath);
      const names = new Set(entries.map((e) => e.name));

      // Detect Flutter project build/ and .dart_tool/
      if (names.has("pubspec.yaml")) {
        const projectName = path.basename(dirPath);
        for (const buildDir of ["build", ".dart_tool"]) {
          if (names.has(buildDir) && Date.now() < deadline) {
            const target = path.join(dirPath, buildDir);
            const sizeBytes = await computePathSize(target, this.safety, deadline);
            if (sizeBytes > 0) {
              out.push({
                name: `${projectName}/${buildDir}`,
                fullPath: target,
                sizeBytes,
                category: "flutterBuilds",
                risk: "safe",
              });
            }
          }
        }
      }

      // Detect AI coding agent worktrees (.claude/worktrees/* and .codex/worktrees/*)
      for (const agentDir of [".claude", ".codex"]) {
        if (names.has(agentDir) && Date.now() < deadline) {
          const wtRoot = path.join(dirPath, agentDir, "worktrees");
          const wtEntries = await safeReaddir(wtRoot);
          for (const wt of wtEntries) {
            if (Date.now() >= deadline) break;
            if (!wt.isDirectory() || wt.isSymbolicLink()) continue;
            const wtPath = path.join(wtRoot, wt.name);
            const [sizeBytes, lastCommitDate] = await Promise.all([
              computePathSize(wtPath, this.safety, deadline),
              readGitLastCommitDate(wtPath),
            ]);
            if (sizeBytes > 0) {
              out.push({
                name: `${path.basename(dirPath)} · ${wt.name}`,
                fullPath: wtPath,
                sizeBytes,
                category: "agentWorktrees",
                risk: "review",
                lastCommitDate,
              });
            }
          }
        }
      }

      for (const entry of entries) {
        if (Date.now() >= deadline) break;
        if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
        if (PROJECT_WALK_PRUNED_DIRS.has(entry.name)) continue;
        if (entry.name.startsWith(".")) continue;
        const child = path.join(dirPath, entry.name);
        if (this.safety.isOpaqueBundle(child)) continue;
        await walk(child, depth + 1);
      }
    };

    await walk(this.home, 0);
    return out;
  }

  private async walkLargeFiles(
    minSizeMB: number,
    budgetMs: number
  ): Promise<{ items: ScannedItem[]; partial: boolean }> {
    const thresholdBytes = minSizeMB * 1_000_000;
    const deadline = Date.now() + budgetMs;
    const found: ScannedItem[] = [];
    const maxDepth = 10;

    const walk = async (dirPath: string, depth: number) => {
      if (depth > maxDepth || Date.now() >= deadline) return;
      if (this.safety.isProtected(dirPath) || this.safety.isOpaqueBundle(dirPath)) {
        return;
      }

      const entries = await safeReaddir(dirPath);
      for (const entry of entries) {
        if (Date.now() >= deadline) break;
        if (entry.isSymbolicLink()) continue;
        const fullPath = path.join(dirPath, entry.name);
        if (this.safety.isProtected(fullPath)) continue;

        if (entry.isFile()) {
          try {
            const st = await fs.lstat(fullPath);
            if (
              !st.isSymbolicLink() &&
              !this.safety.isDatalessPlaceholder(st) &&
              st.size >= thresholdBytes
            ) {
              found.push({
                name: entry.name,
                fullPath,
                sizeBytes: st.size,
                category: "largeFiles",
                risk: "review",
              });
            }
          } catch {
            // Skip unreadable file.
          }
        } else if (entry.isDirectory()) {
          if (LARGE_FILE_PRUNED_DIRS.has(entry.name)) continue;
          if (this.safety.isOpaqueBundle(fullPath)) continue;
          await walk(fullPath, depth + 1);
        }
      }
    };

    await walk(this.home, 0);
    found.sort((a, b) => b.sizeBytes - a.sizeBytes);
    return { items: found, partial: Date.now() >= deadline };
  }

  private async readVolume(): Promise<Record<string, unknown>> {
    try {
      const st = await fs.statfs(this.home);
      const bsize = Number(st.bsize);
      const total = Number(st.blocks) * bsize;
      const available = Number(st.bavail) * bsize;
      const used = Math.max(0, total - available);
      const usedPercent = total > 0 ? Math.round((used / total) * 100) : 0;
      return {
        availablePlainBytes: available,
        availablePlainFormatted: formatBytes(available),
        availableImportantBytes: available,
        availableImportantFormatted: formatBytes(available),
        totalBytes: total,
        totalFormatted: formatBytes(total),
        usedPercent,
      };
    } catch {
      return {
        availablePlainBytes: 0,
        availablePlainFormatted: "0 bytes",
        availableImportantBytes: 0,
        availableImportantFormatted: "0 bytes",
        totalBytes: 0,
        totalFormatted: "0 bytes",
        usedPercent: 0,
      };
    }
  }

  private buildDeveloperJunkGroups(items: ScannedItem[]) {
    const grouped = new Map<DeveloperJunkCategory, ScannedItem[]>();
    for (const item of items) {
      const cat = item.category as DeveloperJunkCategory;
      const list = grouped.get(cat) ?? [];
      list.push(item);
      grouped.set(cat, list);
    }

    const ordered = [...grouped.entries()]
      .map(([category, groupItems]) => {
        const sorted = [...groupItems].sort((a, b) => b.sizeBytes - a.sizeBytes);
        const totalBytes = sorted.reduce((acc, x) => acc + x.sizeBytes, 0);
        return { category, totalBytes, items: sorted };
      })
      .sort((a, b) => {
        if (b.totalBytes !== a.totalBytes) return b.totalBytes - a.totalBytes;
        return a.category.localeCompare(b.category);
      });

    return ordered.map(({ category, totalBytes, items: groupItems }) => {
      const meta = CATEGORY_META[category];
      const capped = groupItems.slice(0, 40).map((item) => {
        const entry: Record<string, unknown> = {
          name: item.name,
          path: tildePath(item.fullPath, this.home),
          sizeBytes: item.sizeBytes,
          sizeFormatted: formatBytes(item.sizeBytes),
          category: item.category,
          risk: item.risk,
        };
        if (item.lastCommitDate) {
          entry.lastCommitIso = item.lastCommitDate.toISOString();
          entry.lastCommitRelative = formatRelativeDate(item.lastCommitDate);
        }
        return entry;
      });
      return {
        category,
        title: meta.title,
        subtitle: meta.note,
        risk: meta.risk,
        totalBytes,
        totalFormatted: formatBytes(totalBytes),
        itemCount: groupItems.length,
        truncatedCount: Math.max(0, groupItems.length - capped.length),
        items: capped,
      };
    });
  }

  private serializeFlatItem(item: ScannedItem) {
    return {
      name: item.name,
      path: tildePath(item.fullPath, this.home),
      sizeBytes: item.sizeBytes,
      sizeFormatted: formatBytes(item.sizeBytes),
      category: item.category,
      risk: item.risk,
    };
  }

  private async buildPayload(params: {
    activeTab: "developer-junk" | "caches" | "large-files";
    cachesItems: ScannedItem[];
    logsItems: ScannedItem[];
    devJunkItems: ScannedItem[];
    largeFiles: ScannedItem[];
    cachesScanned: boolean;
    devJunkScanned: boolean;
    largeFilesScanned: boolean;
    largeFilesPartial: boolean;
    largeFileLimit: number;
    minLargeFileMB: number;
    includeSlowCaches: boolean;
  }): Promise<AuditOutput> {
    const volume = await this.readVolume();
    const appInstalled = isAppInstalled(this.home);
    const appStoreUrl = getAppStoreURL();

    const cachesBytes = params.cachesItems.reduce((s, i) => s + i.sizeBytes, 0);
    const logsBytes = params.logsItems.reduce((s, i) => s + i.sizeBytes, 0);
    const devJunkBytes = params.devJunkItems.reduce((s, i) => s + i.sizeBytes, 0);
    const largeBytes = params.largeFiles.reduce((s, i) => s + i.sizeBytes, 0);

    const safeDevBytes = params.devJunkItems
      .filter((i) => i.risk === "safe")
      .reduce((s, i) => s + i.sizeBytes, 0);
    const reviewDevBytes = params.devJunkItems
      .filter((i) => i.risk === "review")
      .reduce((s, i) => s + i.sizeBytes, 0);
    const cautionDevBytes = params.devJunkItems
      .filter((i) => i.risk === "caution")
      .reduce((s, i) => s + i.sizeBytes, 0);

    const totalReclaimable = cachesBytes + logsBytes + devJunkBytes + largeBytes;

    const structured: Record<string, unknown> = {
      readOnly: true,
      activeTab: params.activeTab,
      scannedAt: new Date().toISOString(),
      appInstalled,
      appStoreUrl,
      websiteUrl: WEBSITE_URL,
      deepLinks: {
        "developer-junk": deepLinkURL("developer-junk"),
        "large-files": deepLinkURL("large-files"),
        caches: deepLinkURL("caches"),
        scan: deepLinkURL("scan"),
      },
      volume,
      flags: {
        cachesScanned: params.cachesScanned,
        devJunkScanned: params.devJunkScanned,
        largeFilesScanned: params.largeFilesScanned,
        largeFilesPartial: params.largeFilesPartial,
        includeSlowCaches: params.includeSlowCaches,
        minLargeFileMB: params.minLargeFileMB,
      },
      totals: {
        reclaimableBytes: totalReclaimable,
        reclaimableFormatted: formatBytes(totalReclaimable),
        cachesAndLogsBytes: cachesBytes + logsBytes,
        cachesAndLogsFormatted: formatBytes(cachesBytes + logsBytes),
        cachesBytes,
        cachesFormatted: formatBytes(cachesBytes),
        logsBytes,
        logsFormatted: formatBytes(logsBytes),
        developerJunkBytes: devJunkBytes,
        developerJunkFormatted: formatBytes(devJunkBytes),
        developerJunkCount: params.devJunkItems.length,
        developerJunkByRisk: {
          safeBytes: safeDevBytes,
          safeFormatted: formatBytes(safeDevBytes),
          reviewBytes: reviewDevBytes,
          reviewFormatted: formatBytes(reviewDevBytes),
          cautionBytes: cautionDevBytes,
          cautionFormatted: formatBytes(cautionDevBytes),
        },
        largeFilesBytes: largeBytes,
        largeFilesFormatted: formatBytes(largeBytes),
        largeFilesCount: params.largeFiles.length,
      },
      developerJunkGroups: this.buildDeveloperJunkGroups(params.devJunkItems),
      cachesItems: params.cachesItems.slice(0, 60).map((i) => this.serializeFlatItem(i)),
      logsItems: params.logsItems.slice(0, 40).map((i) => this.serializeFlatItem(i)),
      largeFilesItems: params.largeFiles
        .slice(0, params.largeFileLimit)
        .map((i) => this.serializeFlatItem(i)),
    };

    const lines: string[] = ["## Disk Reviewer Audit (Read-Only, 100% Local)"];
    lines.push(
      `- **Startup volume:** ${String(volume.availableImportantFormatted)} available of ${String(volume.totalFormatted)} (${String(volume.usedPercent)}% used)`
    );
    lines.push(`- **Total reclaimable found:** **${formatBytes(totalReclaimable)}**`);

    if (params.cachesScanned) {
      lines.push(
        `- **Caches & Logs (Free in Disk Reviewer):** ${formatBytes(cachesBytes + logsBytes)} (Caches: ${formatBytes(cachesBytes)}, Logs: ${formatBytes(logsBytes)})`
      );
    }

    if (params.devJunkScanned) {
      lines.push(
        `- **Developer Junk (Pro):** ${formatBytes(devJunkBytes)} across ${params.devJunkItems.length} items — Safe: ${formatBytes(safeDevBytes)}, Review: ${formatBytes(reviewDevBytes)}, Caution: ${formatBytes(cautionDevBytes)}`
      );
      if (params.devJunkItems.length > 0) {
        lines.push("", "### Top Developer Junk");
        for (const item of params.devJunkItems.slice(0, 8)) {
          const meta = CATEGORY_META[item.category as DeveloperJunkCategory];
          lines.push(
            `- **${formatBytes(item.sizeBytes)}** [${item.risk.toUpperCase()}] ${meta.title}: \`${tildePath(item.fullPath, this.home)}\``
          );
        }
      }
      if (cautionDevBytes > 0) {
        lines.push(
          "",
          "> **Caution:** `.xcarchive` bundles hold dSYMs needed to symbolicate App Store crash reports. Never delete them blindly."
        );
      }
    }

    if (params.largeFilesScanned) {
      lines.push(
        `- **Large Files (Pro):** ${formatBytes(largeBytes)} across ${params.largeFiles.length} files`
      );
      if (params.largeFiles.length > 0) {
        lines.push("", "### Top Large Files");
        for (const item of params.largeFiles.slice(0, 8)) {
          lines.push(
            `- **${formatBytes(item.sizeBytes)}** \`${tildePath(item.fullPath, this.home)}\``
          );
        }
      }
    }

    lines.push("");
    if (appInstalled) {
      lines.push(
        "**Next step (Review first, Trash-only):** Disk Reviewer is installed on this Mac. Call `open_disk_reviewer` (or click **Review & Clean in Disk Reviewer** in the panel) to inspect and move chosen items to the Trash safely."
      );
    } else {
      lines.push(
        `**Next step (Review first, Trash-only):** Nothing was modified. Install **Disk Reviewer** from the Mac App Store (${appStoreUrl}) — Free for Caches, Apps, Similar Photos & AI Agent; Pro ($4.99/year) unlocks Developer Junk and Large Files.`
      );
    }

    return { markdown: lines.join("\n"), structured };
  }
}
