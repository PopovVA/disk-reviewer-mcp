import path from "node:path";

/**
 * Formats byte counts in decimal SI units (matching macOS Finder / ByteCountFormatter .file).
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "Zero KB";
  const units = ["bytes", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unitIdx = 0;
  while (value >= 1000 && unitIdx < units.length - 1) {
    value /= 1000;
    unitIdx += 1;
  }
  if (unitIdx === 0) return `${Math.round(value)} bytes`;
  if (value >= 100) return `${value.toFixed(0)} ${units[unitIdx]}`;
  if (value >= 10) return `${value.toFixed(1)} ${units[unitIdx]}`;
  return `${value.toFixed(2)} ${units[unitIdx]}`;
}

export function tildePath(targetPath: string, homeDir: string): string {
  const resolved = path.resolve(targetPath);
  const resolvedHome = path.resolve(homeDir);
  if (resolved === resolvedHome) return "~";
  if (resolved.startsWith(resolvedHome + path.sep)) {
    return "~" + resolved.slice(resolvedHome.length);
  }
  return resolved;
}

export function formatRelativeDate(date: Date, now: Date = new Date()): string {
  const diffMs = now.getTime() - date.getTime();
  const absSec = Math.max(0, Math.round(Math.abs(diffMs) / 1000));
  const future = diffMs < 0;

  const fmt = (n: number, unit: string) => {
    const plural = n === 1 ? unit : `${unit}s`;
    return future ? `in ${n} ${plural}` : `${n} ${plural} ago`;
  };

  if (absSec < 60) return "just now";
  const mins = Math.round(absSec / 60);
  if (mins < 60) return fmt(mins, "minute");
  const hours = Math.round(mins / 60);
  if (hours < 24) return fmt(hours, "hour");
  const days = Math.round(hours / 24);
  if (days < 30) return fmt(days, "day");
  const months = Math.round(days / 30);
  if (months < 12) return fmt(months, "month");
  const years = Math.round(days / 365);
  return fmt(years, "year");
}
