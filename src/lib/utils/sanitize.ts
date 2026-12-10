/**
 * Client & Server safe HTML and URL sanitizer to protect against XSS (Cross-Site Scripting)
 */

const DANGEROUS_TAGS_REGEX = /<\s*(script|iframe|object|embed|applet|meta|link|style|form|input|button|svg|base)\b[^>]*>.*?<\s*\/\s*\1\s*>|<\s*(script|iframe|object|embed|applet|meta|link|style|form|input|button|svg|base)\b[^>]*>/gi;
const ON_EVENT_REGEX = /\s*on[a-z]+\s*=\s*(['"][^'"]*['"]|[^\s>]+)/gi;
const JAVASCRIPT_PROTOCOL_REGEX = /javascript\s*:\s*[^"'\s>]*/gi;

/**
 * Sanitizes an HTML string by removing executable scripts, event handlers, and dangerous tags.
 * Preserves safe inline tags like <span>, <br>, <b>, <i>, <strong>, etc.
 */
export function sanitizeHtml(html: string): string {
  if (!html || typeof html !== "string") return "";

  return html
    // 1. Remove dangerous executable tags
    .replace(DANGEROUS_TAGS_REGEX, "")
    // 2. Remove all inline event listeners (onerror, onload, onclick, onmouseover, etc.)
    .replace(ON_EVENT_REGEX, "")
    // 3. Remove javascript: pseudo-protocols
    .replace(JAVASCRIPT_PROTOCOL_REGEX, "");
}

/**
 * Validates external URLs to ensure they only use http, https, or valid upi protocols.
 * Prevents javascript: or data: URL injection.
 */
export function sanitizeUrl(url?: string): string {
  if (!url || typeof url !== "string") return "#";
  const trimmed = url.trim();

  // Allow safe protocols only
  if (
    trimmed.startsWith("https://") ||
    trimmed.startsWith("http://") ||
    trimmed.startsWith("upi://") ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("mailto:")
  ) {
    return trimmed;
  }

  // Fallback safe URL
  return "#";
}
