/**
 * The suspicious request rules the proxy applies before anything else
 * (docs/security.md). Each rule names what it saw in a few plain words, and
 * that line goes into the security log; the request text itself never does.
 *
 * Two kinds. `scanner_probe` is a path no page of this site has but tools
 * that hunt for weak servers always ask for: WordPress, PHP, dot files,
 * backups, admin consoles of other products. `suspicious_request` is a
 * request to any path whose query or user agent carries an attack pattern:
 * SQL injection, script injection, path traversal, a template or JNDI probe,
 * or a known attack tool. Both answer a plain 404. One hit only refuses that
 * request; an address that keeps going is blocked by the automatic rules in
 * security_note.
 *
 * The rules stay narrow on purpose, so a person never trips one by reading
 * the site: no page here ends in .php, starts with a dot (except
 * /.well-known) or carries SQL in its query.
 */

export type SuspiciousKind = "scanner_probe" | "suspicious_request";

export interface Suspicion {
  kind: SuspiciousKind;
  reason: string;
}

/** First path segments that only scanners ask for. */
const SCANNER_PREFIXES: Array<[RegExp, string]> = [
  [/^\/(wp-admin|wp-login|wp-content|wp-includes|wp-json|wordpress|xmlrpc)(\/|\.|$)/i, "WordPress path"],
  [/^\/(phpmyadmin|pma|myadmin|phpinfo|adminer|mysql|sqlite)(\/|\.|$)/i, "database console path"],
  [/^\/(cgi-bin|fcgi-bin|boaform|hnap1|goform|setup\.cgi|shell)(\/|$)/i, "device or CGI path"],
  [/^\/(vendor\/phpunit|actuator|server-status|server-info|jmx-console|manager\/html|solr|owa|autodiscover|ecp|telescope|_ignition|laravel)(\/|$)/i, "server console path"],
  [/^\/(config|backup|backups|db|database|dump|old|temp|tmp)\.(json|ya?ml|xml|sql|zip|tar|gz|bak|txt|php)$/i, "backup file"],
];

/** File endings no page or asset of this site has. */
const SCANNER_EXTENSIONS = /\.(php\d?|phtml|asp|aspx|ashx|jsp|jspx|cgi|pl|sh|sql|bak|old|orig|swp|save|ini|env|cfg|conf|log|mdb|tar|tgz|gz|rar|7z|war|DS_Store)$/i;

/** Attack patterns in a decoded path or query. */
const PAYLOADS: Array<[RegExp, string]> = [
  [/\.\.[\\/]|[\\/]\.\.(?:[\\/]|$)/, "path traversal"],
  [/\0/, "null byte"],
  [/\/etc\/(passwd|shadow|hosts)|\bwin\.ini\b|\bboot\.ini\b|\/proc\/self\//i, "system file probe"],
  [/\bunion\b[\s\S]{0,40}\bselect\b|\bselect\b[\s\S]{0,60}\bfrom\b[\s\S]{0,40}\binformation_schema\b/i, "SQL injection"],
  [/\b(sleep|benchmark|pg_sleep)\s*\(\s*\d|\bwaitfor\s+delay\b/i, "SQL timing probe"],
  [/'\s*(or|and)\s*'?\d+'?\s*=\s*'?\d+|'\s*;\s*(drop|delete|insert|update)\b/i, "SQL injection"],
  [/<\s*script\b|javascript\s*:|\bon(error|load)\s*=|<\s*(svg|img|iframe)\b[^>]*\bon\w+\s*=/i, "script injection"],
  [/\$\{\s*jndi\s*:|\$\{\s*(env|sys|lower|upper)\s*:/i, "JNDI probe"],
  [/\{\{\s*\d+\s*\*\s*\d+\s*\}\}|\$\{\s*\d+\s*\*\s*\d+\s*\}|<%=?\s*\d+\s*\*\s*\d+/, "template probe"],
  [/\b(cmd|exec|system|passthru|shell_exec)\s*=|\/bin\/(ba)?sh\b|;\s*(cat|wget|curl)\s/i, "command injection"],
];

/** User agents of attack and scanning tools. */
const TOOLS = /\b(sqlmap|nikto|nmap|masscan|zgrab|acunetix|wpscan|nuclei|dirbuster|gobuster|feroxbuster|ffuf|wfuzz|nessus|openvas|w3af|havij|hydra|netsparker|appscan|jaeles|commix|xsstrike)\b/i;

/** Decodes percent escapes, twice, the way a server behind a server might; junk stays as it came. */
function decode(s: string): string {
  let out = s;
  for (let i = 0; i < 2; i++) {
    try {
      const next = decodeURIComponent(out.replace(/\+/g, " "));
      if (next === out) break;
      out = next;
    } catch {
      break;
    }
  }
  return out;
}

/**
 * What, if anything, is suspicious about the request. `pathname` as Next
 * hands it (still percent encoded), `search` with or without its "?".
 */
export function inspectRequest(r: { pathname: string; search?: string; userAgent?: string | null }): Suspicion | null {
  const raw = r.pathname;
  const path = decode(raw);

  for (const [pattern, reason] of SCANNER_PREFIXES) if (pattern.test(path)) return { kind: "scanner_probe", reason };
  const segments = path.split("/").filter(Boolean);
  if (segments.some((s) => s.startsWith(".") && s !== ".well-known" && s !== "." && s !== "..")) return { kind: "scanner_probe", reason: "dot file path" };
  if (SCANNER_EXTENSIONS.test(path)) return { kind: "scanner_probe", reason: "server file path" };
  if (/%2e%2e|%252e|%c0%ae|%00/i.test(raw)) return { kind: "suspicious_request", reason: "encoded traversal" };

  const query = decode((r.search ?? "").replace(/^\?/, ""));
  for (const [pattern, reason] of PAYLOADS) {
    if (pattern.test(path) || (query && pattern.test(query))) return { kind: "suspicious_request", reason };
  }
  if (r.userAgent && TOOLS.test(r.userAgent)) return { kind: "suspicious_request", reason: "attack tool user agent" };
  return null;
}
