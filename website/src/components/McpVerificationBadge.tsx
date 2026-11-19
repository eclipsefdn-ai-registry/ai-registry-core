import { ShieldCheck, AlertTriangle, BadgeCheck } from "lucide-react";
import type { McpServer, Organization } from "../types";

/**
 * Three-way verification badge for an MCP server:
 *  - mcpRegistryVerified: in the Anthropic MCP registry and not deleted there
 *    (purple).
 *  - publisherClaimedBy: not verified, but a vendor claims to be the
 *    publisher/maintainer (blue) — a self-attested claim, not third-party
 *    registry verification. The claiming org's name is surfaced only in the
 *    tooltip, not the badge text.
 *  - otherwise: not verified and no publisher claim (amber).
 *
 * Not verified means not in the registry, or deleted there; the tooltips say
 * which.
 *
 * `interactive` controls the hover/cursor-help affordance used on card
 * layouts (ServerList, ToolServerCard); detail views omit it.
 */
export function McpVerificationBadge({
  server,
  getOrg,
  interactive = false,
}: {
  server: McpServer;
  getOrg: (id: string) => Organization | undefined;
  interactive?: boolean;
}) {
  const interactiveClasses = interactive
    ? "cursor-help hover:opacity-80 transition-opacity"
    : "";

  const absence =
    server.mcpRegistry?.status === "deleted"
      ? "removed from the Anthropic MCP registry"
      : "not in the Anthropic MCP registry";

  if (server.mcpRegistryVerified) {
    return (
      <span
        className={`inline-flex items-center gap-1 text-xs font-normal px-2 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 ${
          interactive ? "cursor-help hover:bg-primary/20 transition-colors" : ""
        }`}
        title="This server exists in the Anthropic MCP registry"
      >
        <ShieldCheck className="h-3 w-3" />
        Verified
      </span>
    );
  }

  if (server.publisherClaimedBy) {
    const org = getOrg(server.publisherClaimedBy);
    const orgName = org ? org.name : server.publisherClaimedBy;
    return (
      <span
        className={`inline-flex items-center gap-1 text-xs font-normal px-2 py-0.5 rounded-full bg-vendor-verified-bg text-vendor-verified border border-vendor-verified/20 ${interactiveClasses}`}
        title={`This server is ${absence}. ${orgName} claims to be the publisher/maintainer of this server — this is not an Anthropic-registry verification.`}
      >
        <BadgeCheck className="h-3 w-3" />
        Publisher claim
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1 text-xs font-normal px-2 py-0.5 rounded-full bg-warning-bg text-warning border border-warning/20 ${interactiveClasses}`}
      title={`This server is ${absence}`}
    >
      <AlertTriangle className="h-3 w-3" />
      Unverified
    </span>
  );
}
