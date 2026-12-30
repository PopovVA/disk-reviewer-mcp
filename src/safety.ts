import type { Stats } from "node:fs";
import path from "node:path";

/**
 * Open-source read-only safety policy for Disk Reviewer MCP.
 *
 * Prevents scanning protected credential stores, cloud-only placeholders,
 * symlinks, and opaque macOS application/library bundles.
 */
export const PROTECTED_RELATIVE_PATHS = [
  ".ssh",
  ".gnupg",
  ".android/adbkey",
  ".android/adbkey.pub",
  ".npmrc",
  ".pub-cache/credentials.json",
  "Library/Keychains",
  "Library/CloudStorage",
  "Library/Mobile Documents",
  ".Trash",
] as const;

export const OPAQUE_BUNDLE_EXTENSIONS = new Set([
  ".app",
  ".photoslibrary",
  ".photolibrary",
  ".musiclibrary",
  ".tvlibrary",
  ".fcpbundle",
  ".vmwarevm",
  ".parallels",
  ".pvm",
  ".sparsebundle",
  ".sparseimage",
  ".dmg",
  ".pkg",
  ".bundle",
  ".framework",
  ".xcframework",
  ".xcodeproj",
  ".xcworkspace",
  ".lproj",
  ".rtfd",
  ".pages",
  ".numbers",
  ".key",
]);

export class SafetyPolicy {
  private readonly home: string;
  private readonly protectedPrefixes: string[];

  constructor(homeDir: string) {
    this.home = path.resolve(homeDir);
    this.protectedPrefixes = PROTECTED_RELATIVE_PATHS.map((rel) =>
      path.resolve(this.home, rel)
    );
  }

  get homeDir(): string {
    return this.home;
  }

  isInsideHome(targetPath: string): boolean {
    const resolved = path.resolve(targetPath);
    return (
      resolved === this.home || resolved.startsWith(this.home + path.sep)
    );
  }

  isProtected(targetPath: string): boolean {
    const resolved = path.resolve(targetPath);
    return this.protectedPrefixes.some(
      (prefix) =>
        resolved === prefix || resolved.startsWith(prefix + path.sep)
    );
  }

  isOpaqueBundle(targetPath: string): boolean {
    const ext = path.extname(targetPath).toLowerCase();
    return ext.length > 0 && OPAQUE_BUNDLE_EXTENSIONS.has(ext);
  }

  /**
   * Detects cloud-only / dataless placeholders (e.g. iCloud Drive evicted files)
   * where logical size is non-zero but zero 512-byte disk blocks are allocated.
   */
  isDatalessPlaceholder(stat: Stats): boolean {
    return (
      stat.isFile() &&
      stat.size > 0 &&
      typeof stat.blocks === "number" &&
      stat.blocks === 0
    );
  }
}
