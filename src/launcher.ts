import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const BUNDLE_IDENTIFIER = "com.apissystems.diskreviewer";
export const PROVIDER_TOKEN = "129201965";
export const DEFAULT_CAMPAIGN = "mcp_plugin";
export const WEBSITE_URL = "https://diskreviewer.com/";

export interface OpenOutcome {
  appInstalled: boolean;
  action: string;
  targetSection: string;
  openedURL: string;
  fallbackUsed: boolean;
  message: string;
}

export function getCampaignToken(
  env: NodeJS.ProcessEnv = process.env
): string {
  const raw = env.DISK_REVIEWER_CAMPAIGN;
  if (!raw) return DEFAULT_CAMPAIGN;
  const filtered = raw.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 36);
  return filtered.length > 0 ? filtered : DEFAULT_CAMPAIGN;
}

export function getAppStoreURL(env: NodeJS.ProcessEnv = process.env): string {
  const ct = getCampaignToken(env);
  return `https://apps.apple.com/app/apple-store/id6793253430?pt=${PROVIDER_TOKEN}&ct=${ct}&mt=8`;
}

export function normalizeSection(raw?: string | null): string {
  if (!raw) return "developer-junk";
  const cleaned = raw.trim().toLowerCase();
  switch (cleaned) {
    case "developer-junk":
    case "developerjunk":
    case "developer_junk":
    case "dev":
      return "developer-junk";
    case "large-files":
    case "largefiles":
    case "large_files":
    case "large":
      return "large-files";
    case "scan":
    case "smart-scan":
      return "scan";
    case "caches":
    case "logs":
      return "caches";
    case "apps":
    case "applications":
    case "leftovers":
      return "apps";
    case "photos":
    case "similar-photos":
      return "photos";
    default:
      return "developer-junk";
  }
}

export function deepLinkURL(
  section: string,
  env: NodeJS.ProcessEnv = process.env
): string {
  const normalized = normalizeSection(section);
  return `diskreviewer://section/${normalized}?source=${getCampaignToken(env)}`;
}

function hasExpectedBundleID(appBundlePath: string): boolean {
  try {
    const plistPath = path.join(appBundlePath, "Contents", "Info.plist");
    const content = readFileSync(plistPath, "utf8");
    return content.includes(BUNDLE_IDENTIFIER);
  } catch {
    return false;
  }
}

export function isAppInstalled(homeDir: string = os.homedir()): boolean {
  if (process.platform !== "darwin") return false;
  const candidates = [
    "/Applications/Disk Reviewer.app",
    path.join(homeDir, "Applications", "Disk Reviewer.app"),
  ];
  return candidates.some(hasExpectedBundleID);
}

async function runMacOpen(args: string[]): Promise<boolean> {
  if (process.platform !== "darwin") return false;
  try {
    await execFileAsync("/usr/bin/open", args, { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

export async function openDiskReviewer(
  rawSection?: string | null,
  openStoreIfMissing = true,
  env: NodeJS.ProcessEnv = process.env
): Promise<OpenOutcome> {
  const section = normalizeSection(rawSection);
  const storeUrl = getAppStoreURL(env);
  const installed = isAppInstalled();

  if (installed) {
    const link = deepLinkURL(section, env);
    if (await runMacOpen([link])) {
      return {
        appInstalled: true,
        action: "opened_app_deep_link",
        targetSection: section,
        openedURL: link,
        fallbackUsed: false,
        message: `Opened Disk Reviewer at the ${section} section for review-first cleanup.`,
      };
    }

    const openedByBundle = await runMacOpen(["-b", BUNDLE_IDENTIFIER]);
    return {
      appInstalled: true,
      action: openedByBundle ? "opened_app_bundle" : "failed_open_app",
      targetSection: section,
      openedURL: link,
      fallbackUsed: true,
      message: openedByBundle
        ? `Opened Disk Reviewer (update the app to jump directly to ${section}).`
        : "Disk Reviewer is installed, but macOS could not activate it automatically.",
    };
  }

  if (openStoreIfMissing && process.platform === "darwin") {
    await runMacOpen([storeUrl]);
    return {
      appInstalled: false,
      action: "opened_app_store",
      targetSection: section,
      openedURL: storeUrl,
      fallbackUsed: false,
      message: `Disk Reviewer is not installed yet. Opened the Mac App Store page (${storeUrl}).`,
    };
  }

  return {
    appInstalled: false,
    action: "install_required",
    targetSection: section,
    openedURL: storeUrl,
    fallbackUsed: false,
    message: `Disk Reviewer is not installed. Install it from the Mac App Store: ${storeUrl}`,
  };
}
