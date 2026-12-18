import { apmMarketplaceUrl } from "../../src/apm-urls.js";
import type { Plugin } from "./types";

/**
 * What an APM (github.com/microsoft/apm) user copies to install only what one
 * organization approved: the organization's published marketplace declared in
 * the project's `apm.yml`, and its published policy at install and in CI.
 * Every rule here was checked against APM 0.42.0; see src/apm-policy-output.ts
 * for the policy itself.
 */
export interface ApmSetup {
  // Lines for the project's `apm.yml`, with one of the organization's plugins
  // as the example dependency. Not a whole file: APM also requires `name` and
  // `version` there, which `apm init` writes.
  apmYml: string;
  installCommand: string;
  auditCommand: string;
  // Sets the policy once for the shell, in place of `--policy` on every
  // command. APM 0.42.0 and later.
  policySourceCommand: string;
  // The plugin the snippet uses as its example.
  examplePluginId: string;
  // Whether the snippet sets `targets: [copilot]`, which it does when the
  // example is an Agent Plugin.
  copilotTarget: boolean;
}

type ApmSetupPlugin = Pick<
  Plugin,
  "pluginId" | "isAgentPlugin" | "publishedMarketplaces"
>;

/**
 * Builds the "Use with APM" block for one organization, or nothing when the
 * organization lacks either published file or its marketplace lists none of
 * the plugins given.
 *
 * `baseUrl` is the site's full base URL (see marketplaceCommand for why the
 * origin isn't enough). `files` is what `orgs/<id>.json` says was written.
 *
 * The policy URL follows the current deployment. The marketplace source uses
 * the canonical origin allowed by the generated policy, including on previews.
 * The marketplace and entry names come from the plugins'
 * `publishedMarketplaces` records, which consolidation reads off the files it
 * writes, so the snippet names an entry that exists.
 *
 * The example is the first Agent Plugin the marketplace lists, or the first
 * plugin when it lists none. For an Agent Plugin the snippet sets
 * `targets: [copilot]`: APM installs one for that target only, and exits 1
 * for any other. For a plugin that isn't known to be one the target is left
 * to the project.
 */
export function apmSetup(
  baseUrl: string,
  orgId: string,
  files: { hasMarketplace?: boolean; hasApmPolicy?: boolean },
  plugins: readonly ApmSetupPlugin[],
): ApmSetup | undefined {
  if (!files.hasMarketplace || !files.hasApmPolicy) return undefined;

  const listed = plugins.flatMap((plugin) => {
    const listing = plugin.publishedMarketplaces?.find(
      (record) => record.orgId === orgId,
    );
    return listing ? [{ plugin, listing }] : [];
  });
  const example =
    listed.find(({ plugin }) => plugin.isAgentPlugin === true) ?? listed[0];
  if (!example) return undefined;

  const orgBase = `${baseUrl.replace(/\/+$/, "")}/api/v1/orgs/${encodeURIComponent(orgId)}`;
  const policyUrl = `${orgBase}/apm-policy.yml`;
  const { marketplaceName, entryName } = example.listing;

  const copilotTarget = example.plugin.isAgentPlugin === true;
  const lines = [
    ...(copilotTarget ? ["targets: [copilot]"] : []),
    "marketplaces:",
    `  - name: ${marketplaceName}`,
    `    source: ${apmMarketplaceUrl(orgId)}`,
    "dependencies:",
    "  apm:",
    `    - { name: ${entryName}, marketplace: ${marketplaceName} }`,
  ];

  return {
    apmYml: lines.join("\n"),
    installCommand: `apm install --policy ${policyUrl}`,
    auditCommand: `apm audit --ci --policy ${policyUrl}`,
    policySourceCommand: `export APM_POLICY_SOURCE=${policyUrl}`,
    examplePluginId: example.plugin.pluginId,
    copilotTarget,
  };
}

// The id of the "Use with APM" block on an organization page.
export const APM_BLOCK_ID = "use-with-apm";

/**
 * A link to an organization's "Use with APM" block, which a plugin page gives
 * per organization in the plugin's `publishedMarketplaces`. The block sits on
 * the Plugins tab, which the organization page opens for `tab=plugins`.
 */
export function apmBlockLink(orgId: string): string {
  return `/orgs/${encodeURIComponent(orgId)}?tab=plugins#${APM_BLOCK_ID}`;
}
