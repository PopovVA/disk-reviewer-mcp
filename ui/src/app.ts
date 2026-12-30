import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";

declare const __IOS_APP_STORE_URL__: string;
declare const __ANDROID_URL__: string;
declare const __IOS_QR_SVG__: string;
declare const __ANDROID_QR_SVG__: string;

interface ScanRow {
  name: string;
  path: string;
  sizeBytes: number;
  sizeFormatted: string;
  category: string;
  risk: "safe" | "review" | "caution";
  lastCommitRelative?: string;
}

interface DevGroup {
  category: string;
  title: string;
  subtitle: string;
  risk: "safe" | "review" | "caution";
  totalBytes: number;
  totalFormatted: string;
  itemCount: number;
  truncatedCount: number;
  items: ScanRow[];
}

interface AuditData {
  readOnly: boolean;
  activeTab: "developer-junk" | "caches" | "large-files";
  scannedAt: string;
  appInstalled: boolean;
  appStoreUrl: string;
  websiteUrl: string;
  volume: {
    availableImportantFormatted: string;
    totalFormatted: string;
    usedPercent: number;
  };
  flags: {
    cachesScanned: boolean;
    devJunkScanned: boolean;
    largeFilesScanned: boolean;
    largeFilesPartial?: boolean;
    includeSlowCaches: boolean;
    minLargeFileMB: number;
  };
  totals: {
    reclaimableBytes: number;
    reclaimableFormatted: string;
    cachesAndLogsBytes: number;
    cachesAndLogsFormatted: string;
    cachesFormatted: string;
    logsFormatted: string;
    developerJunkBytes: number;
    developerJunkFormatted: string;
    developerJunkCount: number;
    developerJunkByRisk: {
      safeBytes: number;
      safeFormatted: string;
      reviewBytes: number;
      reviewFormatted: string;
      cautionBytes: number;
      cautionFormatted: string;
    };
    largeFilesBytes: number;
    largeFilesFormatted: string;
    largeFilesCount: number;
  };
  developerJunkGroups: DevGroup[];
  cachesItems: ScanRow[];
  logsItems: ScanRow[];
  largeFilesItems: ScanRow[];
}

const app = new App({ name: "Disk Reviewer", version: "1.0.0" }, {});

let audit: AuditData | null = null;
let activeTab: "developer-junk" | "caches" | "large-files" = "developer-junk";
let riskFilter: "all" | "safe" | "review" | "caution" = "all";
let searchQuery = "";
let expandedGroups = new Set<string>();
let isBusy = false;
let busyLabel = "";
let statusMessage = "";
let copiedFlash = false;
let showMobileModal = false;

const root = document.getElementById("root")!;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function initialFor(name: string): string {
  const cleaned = name.replace(/^[\.\-_~\/]+/, "");
  return (cleaned[0] || "D").toUpperCase();
}

function applyTheme(theme?: string) {
  if (!theme) return;
  document.documentElement.setAttribute("data-theme", theme === "dark" ? "dark" : "light");
  applyDocumentTheme(theme as "light" | "dark");
}

function formatTotal(bytes: number, fallback: string): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return fallback;
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1000 && idx < units.length - 1) {
    value /= 1000;
    idx += 1;
  }
  return `${value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[idx]}`;
}

function mergeAudit(incoming: AuditData) {
  if (!audit) {
    audit = incoming;
  } else {
    const devBytes = incoming.flags.devJunkScanned
      ? incoming.totals.developerJunkBytes
      : audit.totals.developerJunkBytes;
    const cacheBytes = incoming.flags.cachesScanned
      ? incoming.totals.cachesAndLogsBytes
      : audit.totals.cachesAndLogsBytes;
    const largeBytes = incoming.flags.largeFilesScanned
      ? incoming.totals.largeFilesBytes
      : audit.totals.largeFilesBytes;
    const combinedBytes = devBytes + cacheBytes + largeBytes;

    audit = {
      ...audit,
      scannedAt: incoming.scannedAt,
      appInstalled: incoming.appInstalled,
      appStoreUrl: incoming.appStoreUrl,
      volume: incoming.volume,
      flags: {
        cachesScanned: audit.flags.cachesScanned || incoming.flags.cachesScanned,
        devJunkScanned: audit.flags.devJunkScanned || incoming.flags.devJunkScanned,
        largeFilesScanned: audit.flags.largeFilesScanned || incoming.flags.largeFilesScanned,
        largeFilesPartial: incoming.flags.largeFilesScanned
          ? incoming.flags.largeFilesPartial
          : audit.flags.largeFilesPartial,
        includeSlowCaches: incoming.flags.devJunkScanned
          ? incoming.flags.includeSlowCaches
          : audit.flags.includeSlowCaches,
        minLargeFileMB: incoming.flags.largeFilesScanned
          ? incoming.flags.minLargeFileMB
          : audit.flags.minLargeFileMB,
      },
      totals: {
        ...audit.totals,
        reclaimableBytes: combinedBytes,
        reclaimableFormatted: formatTotal(combinedBytes, incoming.totals.reclaimableFormatted),
        cachesAndLogsBytes: cacheBytes,
        cachesAndLogsFormatted: incoming.flags.cachesScanned
          ? incoming.totals.cachesAndLogsFormatted
          : audit.totals.cachesAndLogsFormatted,
        cachesFormatted: incoming.flags.cachesScanned
          ? incoming.totals.cachesFormatted
          : audit.totals.cachesFormatted,
        logsFormatted: incoming.flags.cachesScanned
          ? incoming.totals.logsFormatted
          : audit.totals.logsFormatted,
        developerJunkBytes: devBytes,
        developerJunkFormatted: incoming.flags.devJunkScanned
          ? incoming.totals.developerJunkFormatted
          : audit.totals.developerJunkFormatted,
        developerJunkCount: incoming.flags.devJunkScanned
          ? incoming.totals.developerJunkCount
          : audit.totals.developerJunkCount,
        developerJunkByRisk: incoming.flags.devJunkScanned
          ? incoming.totals.developerJunkByRisk
          : audit.totals.developerJunkByRisk,
        largeFilesBytes: largeBytes,
        largeFilesFormatted: incoming.flags.largeFilesScanned
          ? incoming.totals.largeFilesFormatted
          : audit.totals.largeFilesFormatted,
        largeFilesCount: incoming.flags.largeFilesScanned
          ? incoming.totals.largeFilesCount
          : audit.totals.largeFilesCount,
      },
      developerJunkGroups: incoming.flags.devJunkScanned
        ? incoming.developerJunkGroups
        : audit.developerJunkGroups,
      cachesItems: incoming.flags.cachesScanned ? incoming.cachesItems : audit.cachesItems,
      logsItems: incoming.flags.cachesScanned ? incoming.logsItems : audit.logsItems,
      largeFilesItems: incoming.flags.largeFilesScanned
        ? incoming.largeFilesItems
        : audit.largeFilesItems,
    };
  }

  activeTab = incoming.activeTab || activeTab;
  if (expandedGroups.size === 0 && audit.developerJunkGroups.length > 0) {
    audit.developerJunkGroups.slice(0, 2).forEach((g) => expandedGroups.add(g.category));
  }
}

function renderLoading(message: string, showManualTrigger = false) {
  root.innerHTML = `
    <div class="empty">
      <div class="indeterminate"></div>
      <h3>${escapeHtml(message)}</h3>
      <p>Read-only, 100% local audit. Nothing is deleted or uploaded.</p>
      ${
        showManualTrigger
          ? `<button class="btn btn-primary" data-action="rescan">Run Disk Audit</button>`
          : ""
      }
    </div>
  `;
  if (showManualTrigger) {
    root.querySelector<HTMLButtonElement>('[data-action="copy-report"]')?.addEventListener("click", async () => {
    if (!audit) return;
    const ok = await copyText(buildMarkdownReport(audit));
    if (ok) {
      copiedFlash = true;
      statusMessage = "Copied Markdown audit summary to clipboard.";
      render();
      setTimeout(() => {
        copiedFlash = false;
        render();
      }, 1800);
    } else {
      statusMessage = "Clipboard access is unavailable in this pane.";
      render();
    }
  });

  root.querySelector<HTMLButtonElement>('[data-action="scan-cocoapods"]')?.addEventListener("click", async () => {
    const res = await callServer("scan_developer_junk", { includeSlowCaches: true }, "Scanning…");
    if (res?.structuredContent) {
      mergeAudit(res.structuredContent as unknown as AuditData);
      render();
    }
  });

  root.querySelector<HTMLButtonElement>('[data-action="rescan"]')?.addEventListener("click", runRescan);
  }
}

function matchesSearch(item: { name: string; path: string }): boolean {
  const q = searchQuery.trim().toLowerCase();
  if (!q) return true;
  return item.name.toLowerCase().includes(q) || item.path.toLowerCase().includes(q);
}

function renderFlatRows(rows: ScanRow[], emptyTitle: string, emptyBody: string): string {
  const filtered = rows.filter(matchesSearch);
  if (!filtered.length) {
    return `<div class="empty"><h3>${escapeHtml(emptyTitle)}</h3><p>${escapeHtml(emptyBody)}</p></div>`;
  }
  return `
    <div class="item-list" style="margin-left:0;border-top:none;">
      ${filtered
        .map(
          (item) => `
          <div class="item-row">
            <div class="item-left">
              <div class="initial-tile">${escapeHtml(initialFor(item.name))}</div>
              <div class="item-main">
                <div class="item-name">${escapeHtml(item.name)}</div>
                <div class="item-path">${escapeHtml(
                  item.lastCommitRelative
                    ? `Last commit ${item.lastCommitRelative} · ${item.path}`
                    : item.path
                )}</div>
              </div>
            </div>
            <div class="item-size tabular">${escapeHtml(item.sizeFormatted)}</div>
          </div>`
        )
        .join("")}
    </div>
  `;
}

function renderDeveloperJunk(data: AuditData): string {
  if (!data.flags.devJunkScanned) {
    return `
      <div class="empty">
        <h3>Developer Junk not scanned yet</h3>
        <p>Inspect Xcode DerivedData, Simulators, npm, Gradle, pub-cache, Flutter builds, extra SDKs, and AI agent worktrees.</p>
        <button class="btn btn-primary" data-action="scan-dev" ${isBusy ? "disabled" : ""}>Scan Developer Junk</button>
      </div>
    `;
  }

  const q = searchQuery.trim().toLowerCase();
  const groups = data.developerJunkGroups
    .filter((g) => riskFilter === "all" || g.risk === riskFilter)
    .map((g) => {
      if (!q) return g;
      const groupMatch = g.title.toLowerCase().includes(q) || g.category.toLowerCase().includes(q);
      const matchedItems = groupMatch ? g.items : g.items.filter(matchesSearch);
      return { ...g, items: matchedItems };
    })
    .filter((g) => !q || g.items.length > 0);

  const cautionNotice =
    data.totals.developerJunkByRisk.cautionBytes > 0
      ? `<div class="caution-banner"><strong>Caution items found (${escapeHtml(
          data.totals.developerJunkByRisk.cautionFormatted
        )}):</strong> <code>.xcarchive</code> bundles hold dSYMs needed to symbolicate crash reports from shipped App Store builds. Never delete blindly.</div>`
      : "";

  if (!groups.length) {
    return `${cautionNotice}<div class="empty"><h3>Nothing matched</h3><p>No developer junk matched the current risk filter or search.</p></div>`;
  }

  const maxGroupBytes = Math.max(1, ...groups.map((g) => g.totalBytes));

  return (
    cautionNotice +
    groups
      .map((group) => {
        const isOpen = q.length > 0 || expandedGroups.has(group.category);
        const pct = Math.max(4, Math.round((group.totalBytes / maxGroupBytes) * 100));
        return `
        <div class="group">
          <button class="group-header" data-toggle-group="${escapeHtml(group.category)}">
            <span class="group-left">
              <span class="chevron ${isOpen ? "open" : ""}">▸</span>
              <span class="group-title">${escapeHtml(group.title)}</span>
              <span class="group-count tabular">(${group.itemCount})</span>
              <span class="risk-badge risk-${group.risk}">${escapeHtml(group.risk)}</span>
            </span>
            <span class="item-size tabular">${escapeHtml(group.totalFormatted)}</span>
          </button>
          <div class="group-meta-row">
            <span class="group-note">${escapeHtml(group.subtitle)}</span>
            <span class="prop-bar-track"><span class="prop-bar-fill" style="width:${pct}%"></span></span>
          </div>
          ${
            isOpen
              ? `<div class="item-list">
                  ${group.items
                    .map(
                      (item) => `
                    <div class="item-row">
                      <div class="item-left">
                        <div class="initial-tile">${escapeHtml(initialFor(item.name))}</div>
                        <div class="item-main">
                          <div class="item-name">${escapeHtml(item.name)}</div>
                          <div class="item-path">${escapeHtml(
                            item.lastCommitRelative
                              ? `Last commit ${item.lastCommitRelative} · ${item.path}`
                              : item.path
                          )}</div>
                        </div>
                      </div>
                      <div class="item-size tabular">${escapeHtml(item.sizeFormatted)}</div>
                    </div>`
                    )
                    .join("")}
                  ${
                    group.truncatedCount > 0 && !q
                      ? `<div class="group-note" style="padding:8px 6px 2px;">+${group.truncatedCount} more items visible in Disk Reviewer.</div>`
                      : ""
                  }
                </div>`
              : ""
          }
        </div>`;
      })
      .join("")
  );
}

function renderCaches(data: AuditData): string {
  if (!data.flags.cachesScanned) {
    return `
      <div class="empty">
        <h3>Caches &amp; Logs not scanned yet</h3>
        <p>Run an overview scan to inspect ~/Library/Caches and ~/Library/Logs.</p>
        <button class="btn btn-primary" data-action="rescan" ${isBusy ? "disabled" : ""}>Run Overview Scan</button>
      </div>
    `;
  }
  const combined = [...data.cachesItems, ...data.logsItems].sort(
    (a, b) => b.sizeBytes - a.sizeBytes
  );
  return renderFlatRows(
    combined,
    "Caches & Logs are clean",
    "No reclaimable caches or logs matched in your Home folder."
  );
}

function renderLargeFiles(data: AuditData): string {
  if (isBusy && activeTab === "large-files") {
    return `
      <div class="empty">
        <div class="indeterminate"></div>
        <h3>Searching for large files…</h3>
        <p>Walking your Home folder for files ≥ 500 MB without touching cloud placeholders or library bundles.</p>
      </div>
    `;
  }
  if (!data.flags.largeFilesScanned) {
    return `
      <div class="empty">
        <h3>Scan Large Files on demand</h3>
        <p>Walks your Home folder for regular files ≥ 500 MB. Skips symlinks, protected system stores, opaque library bundles, and iCloud placeholders.</p>
        <button class="btn btn-primary" data-action="scan-large" ${isBusy ? "disabled" : ""}>Scan Large Files</button>
      </div>
    `;
  }
  const partialNote = data.flags.largeFilesPartial
    ? `<div class="caution-banner"><strong>Quick-scan limit reached (25 s):</strong> Showing the largest files found so far. Open <strong>Disk Reviewer</strong> for a complete whole-disk scan.</div>`
    : "";
  return (
    partialNote +
    renderFlatRows(
      data.largeFilesItems,
      "No large files found",
      `No regular files ≥ ${data.flags.minLargeFileMB} MB matched outside protected paths.`
    )
  );
}

function renderMobileCards(): string {
  return `
    <div class="mobile-grid">
      <div class="mobile-card">
        <div class="qr-box" aria-label="iPhone App Store QR code">${__IOS_QR_SVG__}</div>
        <div class="mobile-card-body">
          <div class="mobile-card-title">iPhone <span class="plan-tag">App Store</span></div>
          <div class="mobile-card-note">Clean similar photos, compress videos, merge duplicate contacts &amp; old events. Universal Pro covers Mac + iPhone.</div>
          <button class="mobile-link" data-open-url="${escapeHtml(__IOS_APP_STORE_URL__)}">Open on App Store →</button>
        </div>
      </div>
      <div class="mobile-card">
        <div class="qr-box" aria-label="Android Disk Reviewer QR code">${__ANDROID_QR_SVG__}</div>
        <div class="mobile-card-body">
          <div class="mobile-card-title">Android <span class="plan-tag">Coming soon</span></div>
          <div class="mobile-card-note">Same review-first, 100% local cleanup for Android phones. Scan or visit diskreviewer.com for release updates.</div>
          <button class="mobile-link" data-open-url="${escapeHtml(__ANDROID_URL__)}">Visit diskreviewer.com →</button>
        </div>
      </div>
    </div>
  `;
}

function renderMobileSection(): string {
  return `
    <section class="mobile-strip">
      <div class="mobile-strip-head">
        <h2 class="mobile-strip-title">Also on your phone</h2>
        <span class="mobile-strip-sub">Scan with your phone camera to download</span>
      </div>
      ${renderMobileCards()}
    </section>
  `;
}

function render() {
  if (!audit) {
    renderLoading("Scanning your Mac…", true);
    return;
  }

  const data = audit;
  const tabBody =
    activeTab === "developer-junk"
      ? renderDeveloperJunk(data)
      : activeTab === "caches"
      ? renderCaches(data)
      : renderLargeFiles(data);

  const ctaLabel = data.appInstalled
    ? "Review & Clean in Disk Reviewer →"
    : "Get Disk Reviewer · Mac App Store →";

  const footerNote = data.appInstalled
    ? `<strong>Review first, Trash-only.</strong> Disk Reviewer is installed on this Mac — open it to select items and move them safely to the Trash.`
    : `<strong>Read-only audit — nothing is removed here.</strong> Free for Caches, Apps, Similar Photos &amp; AI Agent · Pro ($4.99/yr) unlocks Developer Junk &amp; Large Files.`;

  const activeInput = document.activeElement as HTMLInputElement | null;
  const preserveSearchFocus = activeInput?.classList.contains("search-input") ?? false;
  const cursorPos = preserveSearchFocus ? activeInput?.selectionStart ?? searchQuery.length : 0;

  root.innerHTML = `
    <header class="header">
      <div class="brand">
        <div class="monogram">DR</div>
        <div>
          <div class="wordmark-row">
            <h1 class="wordmark">Disk Reviewer</h1>
            <span class="local-tag">Read-only · 100% local</span>
          </div>
          <p class="subtitle">See what is eating your Mac’s disk, then decide</p>
        </div>
      </div>
      <div class="header-actions">
        <button class="btn" data-action="copy-report">${copiedFlash ? "Copied ✓" : "Copy report"}</button>
        <button class="btn" data-action="rescan" ${isBusy ? "disabled" : ""}>${
    isBusy ? escapeHtml(busyLabel || "Scanning…") : "Scan again"
  }</button>
      </div>
    </header>

    <section class="hero">
      <div class="hero-top">
        <div>
          <div class="hero-stat-label">Reclaimable found</div>
          <div class="hero-stat-value tabular">${escapeHtml(data.totals.reclaimableFormatted)}</div>
          <div class="hero-stat-sub tabular">Safe ${escapeHtml(
            data.totals.developerJunkByRisk.safeFormatted
          )} dev · Review ${escapeHtml(data.totals.developerJunkByRisk.reviewFormatted)} dev · ${escapeHtml(
    data.totals.cachesAndLogsFormatted
  )} caches &amp; logs</div>
        </div>

        <div class="volume-box">
          <div class="volume-meta">
            <span>Startup disk</span>
            <span class="tabular"><strong>${escapeHtml(
              data.volume.availableImportantFormatted
            )}</strong> free</span>
          </div>
          <div class="volume-track">
            <div class="volume-fill" style="width:${Math.min(100, Math.max(0, data.volume.usedPercent))}%"></div>
          </div>
          <div class="volume-sub tabular">
            <span>${data.volume.usedPercent}% used</span>
            <span>${escapeHtml(data.volume.totalFormatted)} total</span>
          </div>
        </div>
      </div>

      <div class="kpis">
        <button class="kpi ${activeTab === "developer-junk" ? "active" : ""}" data-tab="developer-junk">
          <div class="kpi-top">
            <span class="kpi-label">Developer Junk</span>
            <span class="plan-tag">Pro</span>
          </div>
          <div class="kpi-value tabular">${
            data.flags.devJunkScanned ? escapeHtml(data.totals.developerJunkFormatted) : "—"
          }</div>
          <div class="kpi-sub tabular">${
            data.flags.devJunkScanned
              ? `${data.totals.developerJunkCount} items across ${data.developerJunkGroups.length} categories`
              : "Click to scan"
          }</div>
        </button>

        <button class="kpi ${activeTab === "caches" ? "active" : ""}" data-tab="caches">
          <div class="kpi-top">
            <span class="kpi-label">Caches &amp; Logs</span>
            <span class="plan-tag">Free</span>
          </div>
          <div class="kpi-value tabular">${
            data.flags.cachesScanned ? escapeHtml(data.totals.cachesAndLogsFormatted) : "—"
          }</div>
          <div class="kpi-sub tabular">${
            data.flags.cachesScanned
              ? `Caches ${escapeHtml(data.totals.cachesFormatted)} · Logs ${escapeHtml(
                  data.totals.logsFormatted
                )}`
              : "Click to scan"
          }</div>
        </button>

        <button class="kpi ${activeTab === "large-files" ? "active" : ""}" data-tab="large-files">
          <div class="kpi-top">
            <span class="kpi-label">Large Files</span>
            <span class="plan-tag">Pro</span>
          </div>
          <div class="kpi-value tabular">${
            data.flags.largeFilesScanned ? escapeHtml(data.totals.largeFilesFormatted) : "On demand"
          }</div>
          <div class="kpi-sub tabular">${
            data.flags.largeFilesScanned
              ? `${data.totals.largeFilesCount} files ≥ ${data.flags.minLargeFileMB} MB`
              : "Whole-Home walk ≥ 500 MB"
          }</div>
        </button>
      </div>
    </section>

    <nav class="toolbar">
      <div class="filters">
        ${
          activeTab === "developer-junk" && data.flags.devJunkScanned
            ? (["all", "safe", "review", "caution"] as const)
                .map(
                  (level) =>
                    `<button class="pill ${riskFilter === level ? "active" : ""}" data-risk="${level}">${
                      level[0].toUpperCase() + level.slice(1)
                    }</button>`
                )
                .join("") +
              (!data.flags.includeSlowCaches
                ? `<button class="pill" data-action="scan-cocoapods" ${
                    isBusy ? "disabled" : ""
                  }>+ CocoaPods</button>`
                : `<span class="local-tag">CocoaPods included</span>`)
            : `<span style="font-size:12px;color:var(--dr-muted);">${
                activeTab === "caches"
                  ? "Home ~/Library/Caches and ~/Library/Logs"
                  : "Regular files ≥ 500 MB outside protected paths"
              }</span>`
        }
      </div>
      <input class="search-input" type="search" placeholder="Filter paths or tools…" value="${escapeHtml(
        searchQuery
      )}" />
    </nav>

    <main class="content">
      ${tabBody}
      ${renderMobileSection()}
    </main>

    <footer class="footer">
      <div class="footer-note">
        ${footerNote}
        ${statusMessage ? `<div class="status-toast">${escapeHtml(statusMessage)}</div>` : ""}
      </div>
      <div class="footer-actions">
        <button class="btn" data-action="toggle-mobile-modal">iPhone &amp; Android QR</button>
        <button class="btn btn-primary" data-action="open-app" ${isBusy ? "disabled" : ""}>${escapeHtml(
    ctaLabel
  )}</button>
      </div>
    </footer>

    ${
      showMobileModal
        ? `<div class="modal-scrim" data-action="close-mobile-modal">
            <div class="modal-card" role="dialog" aria-modal="true" aria-label="Disk Reviewer on iPhone and Android">
              <div class="modal-head">
                <div>
                  <h2 class="modal-title">Get Disk Reviewer on your phone</h2>
                  <p class="modal-sub">Point your camera at a QR code — review-first, 100% local cleanup on mobile too.</p>
                </div>
                <button class="btn" data-action="close-mobile-modal">Close</button>
              </div>
              ${renderMobileCards()}
            </div>
          </div>`
        : ""
    }
  `;

  bindEvents();

  if (preserveSearchFocus) {
    const input = root.querySelector<HTMLInputElement>(".search-input");
    if (input) {
      input.focus();
      input.setSelectionRange(cursorPos, cursorPos);
    }
  }
}

async function callServer(name: string, args: Record<string, unknown>, label: string) {
  const caps = app.getHostCapabilities();
  if (!caps?.serverTools) {
    statusMessage = "Server tool calls are unavailable in this view.";
    render();
    return null;
  }
  isBusy = true;
  busyLabel = label;
  statusMessage = "";
  render();
  try {
    return await app.callServerTool({ name, arguments: args });
  } catch (err) {
    statusMessage = `Action failed: ${err instanceof Error ? err.message : String(err)}`;
    return null;
  } finally {
    isBusy = false;
    busyLabel = "";
    render();
  }
}

function buildMarkdownReport(data: AuditData): string {
  const lines = [
    `# Disk Reviewer Audit (Read-Only, 100% Local)`,
    `- Startup disk: ${data.volume.availableImportantFormatted} free of ${data.volume.totalFormatted} (${data.volume.usedPercent}% used)`,
    `- Total reclaimable found: ${data.totals.reclaimableFormatted}`,
  ];
  if (data.flags.devJunkScanned) {
    lines.push(
      `- Developer Junk (Pro): ${data.totals.developerJunkFormatted} (${data.totals.developerJunkCount} items — Safe: ${data.totals.developerJunkByRisk.safeFormatted}, Review: ${data.totals.developerJunkByRisk.reviewFormatted}, Caution: ${data.totals.developerJunkByRisk.cautionFormatted})`
    );
    for (const g of data.developerJunkGroups) {
      lines.push(`  - [${g.risk.toUpperCase()}] ${g.title}: ${g.totalFormatted} (${g.itemCount})`);
    }
  }
  if (data.flags.cachesScanned) {
    lines.push(
      `- Caches & Logs (Free): ${data.totals.cachesAndLogsFormatted} (Caches: ${data.totals.cachesFormatted}, Logs: ${data.totals.logsFormatted})`
    );
  }
  if (data.flags.largeFilesScanned) {
    lines.push(
      `- Large Files (Pro): ${data.totals.largeFilesFormatted} (${data.totals.largeFilesCount} files ≥ ${data.flags.minLargeFileMB} MB)`
    );
    for (const f of data.largeFilesItems.slice(0, 15)) {
      lines.push(`  - ${f.sizeFormatted} ${f.path}`);
    }
  }
  return lines.join("\n");
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand inside sandboxed iframe.
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand("copy");
  ta.remove();
  return ok;
}

async function runRescan() {
  const res = await callServer(
    "scan_disk_overview",
    { includeLargeFiles: audit?.flags.largeFilesScanned ?? false },
    "Scanning…"
  );
  if (res?.structuredContent) {
    mergeAudit(res.structuredContent as unknown as AuditData);
    render();
  }
}

function bindEvents() {
  root.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeTab = btn.dataset.tab as typeof activeTab;
      render();
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-risk]").forEach((btn) => {
    btn.addEventListener("click", () => {
      riskFilter = btn.dataset.risk as typeof riskFilter;
      render();
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-toggle-group]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cat = btn.dataset.toggleGroup!;
      if (expandedGroups.has(cat)) {
        expandedGroups.delete(cat);
      } else {
        expandedGroups.add(cat);
      }
      render();
    });
  });

  root.querySelector<HTMLInputElement>(".search-input")?.addEventListener("input", (ev) => {
    searchQuery = (ev.target as HTMLInputElement).value;
    render();
  });

  root.querySelector<HTMLButtonElement>('[data-action="copy-report"]')?.addEventListener("click", async () => {
    if (!audit) return;
    const ok = await copyText(buildMarkdownReport(audit));
    if (ok) {
      copiedFlash = true;
      statusMessage = "Copied Markdown audit summary to clipboard.";
      render();
      setTimeout(() => {
        copiedFlash = false;
        render();
      }, 1800);
    } else {
      statusMessage = "Clipboard access is unavailable in this pane.";
      render();
    }
  });

  root.querySelector<HTMLButtonElement>('[data-action="scan-cocoapods"]')?.addEventListener("click", async () => {
    const res = await callServer("scan_developer_junk", { includeSlowCaches: true }, "Scanning…");
    if (res?.structuredContent) {
      mergeAudit(res.structuredContent as unknown as AuditData);
      render();
    }
  });

  root.querySelector<HTMLButtonElement>('[data-action="rescan"]')?.addEventListener("click", runRescan);

  root.querySelector<HTMLButtonElement>('[data-action="scan-dev"]')?.addEventListener("click", async () => {
    const res = await callServer("scan_developer_junk", {}, "Scanning…");
    if (res?.structuredContent) {
      mergeAudit(res.structuredContent as unknown as AuditData);
      render();
    }
  });

  root.querySelector<HTMLButtonElement>('[data-action="scan-large"]')?.addEventListener("click", async () => {
    const res = await callServer("scan_large_files", { minSizeMB: 500, limit: 50 }, "Scanning…");
    if (res?.structuredContent) {
      mergeAudit(res.structuredContent as unknown as AuditData);
      render();
    }
  });

  root.querySelector<HTMLButtonElement>('[data-action="toggle-mobile-modal"]')?.addEventListener("click", () => {
    showMobileModal = !showMobileModal;
    render();
  });

  root.querySelectorAll<HTMLElement>('[data-action="close-mobile-modal"]').forEach((el) => {
    el.addEventListener("click", (ev) => {
      if (ev.target === el) {
        showMobileModal = false;
        render();
      }
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-open-url]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const url = btn.dataset.openUrl!;
      const caps = app.getHostCapabilities();
      if (caps?.openLinks) {
        await app.openLink({ url });
        statusMessage = `Opened ${url.includes("apps.apple.com") ? "App Store" : "diskreviewer.com"}.`;
        render();
      } else {
        const ok = await copyText(url);
        statusMessage = ok ? `Copied link: ${url}` : url;
        render();
      }
    });
  });

  root.querySelector<HTMLButtonElement>('[data-action="open-app"]')?.addEventListener("click", async () => {
    if (!audit) return;
    if (!audit.appInstalled) {
      const caps = app.getHostCapabilities();
      if (caps?.openLinks) {
        await app.openLink({ url: audit.appStoreUrl });
        statusMessage = "Opened Disk Reviewer on the Mac App Store.";
        render();
        return;
      }
    }
    const res = await callServer(
      "open_disk_reviewer",
      { section: activeTab, openStoreIfMissing: true },
      "Opening…"
    );
    const textBlock = res?.content?.find((c) => c.type === "text") as { text?: string } | undefined;
    if (textBlock?.text) {
      statusMessage = textBlock.text;
      render();
    }
  });
}

// Register handlers BEFORE connect() per MCP Apps spec.
app.ontoolinput = () => {
  if (!audit) renderLoading("Scanning your Mac…");
};

app.ontoolresult = (result) => {
  if (result.structuredContent) {
    const payload = result.structuredContent as Record<string, unknown>;
    if ("totals" in payload) {
      mergeAudit(payload as unknown as AuditData);
      render();
      return;
    }
  }
  render();
};

app.ontoolcancelled = () => {
  statusMessage = "Scan cancelled.";
  isBusy = false;
  render();
};

app.onhostcontextchanged = (ctx) => {
  if (ctx.theme) applyTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
};

async function boot() {
  await app.connect();
  const ctx = app.getHostContext();
  if (ctx?.theme) applyTheme(ctx.theme);
  if (ctx?.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
}

boot();
