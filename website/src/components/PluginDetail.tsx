import { useState } from "react";
import { ArrowLeft, CircleAlert } from "lucide-react";
import { Link } from "react-router-dom";
import type {
  Plugin,
  Organization,
  Tool,
  ContainedSkill,
  ContainedMcpServer,
} from "../types";
import { sanitizeUrl } from "../sanitize";
import { ApprovalCard } from "./ServerDetail";
import { sourceTreeUrl } from "../cliSource";
import {
  pluginInstallOptions,
  registryCliPluginCommand,
  type InstallStep,
  type PluginInstallOption,
} from "../installCommand";
import { sourceLinkTitle } from "../approvedTarget";
import { InstallFromCli } from "./InstallFromCli";
import { TabButtons } from "./TabButtons";
import { ApprovedTarget } from "./ApprovedTarget";
import { AgentPluginBadge } from "./AgentPluginBadge";
import { apmBlockLink } from "../apmSetup";

export function PluginDetail({
  plugin,
  getOrg,
  getTool,
  onBack,
  generatedAt,
}: {
  plugin: Plugin;
  getOrg: (id: string) => Organization | undefined;
  getTool: (id: string) => Tool | undefined;
  onBack: () => void;
  generatedAt?: string;
}) {
  const sourceUrl = sourceTreeUrl(plugin.source);

  return (
    <div className="bg-card border border-primary/50 rounded-xl p-6 shadow-md">
      <button
        className="inline-flex items-center gap-1 text-sm text-primary hover:underline mb-4"
        onClick={onBack}
      >
        <ArrowLeft className="h-4 w-4" />
        Back to list
      </button>
      <h2 className="text-xl font-bold mb-1">{plugin.name}</h2>
      <p className="text-muted-foreground mb-4">{plugin.description}</p>
      <div className="flex gap-3 mb-4 flex-wrap items-center text-sm">
        <AgentPluginBadge plugin={plugin} />
        <span className="text-muted-foreground font-mono text-xs">
          {plugin.pluginId}
        </span>
        <ApprovedTarget entry={plugin} generatedAt={generatedAt} />
        {/* Labelled as the manifest's, and printed as published: nothing ties
            it to the ref, and a plugin pinned to 2.6.0 can declare 1.0.0. */}
        {plugin.version && (
          <span
            className="text-muted-foreground text-xs cursor-help"
            title="What plugin.json declares at the commit this entry's hash was computed at, which is separate from any ref the approval names."
          >
            plugin.json version {plugin.version}
          </span>
        )}
        <span className="text-muted-foreground text-xs">
          Hash: {plugin.contentHash}
        </span>
        {sanitizeUrl(sourceUrl) && (
          <a
            href={sanitizeUrl(sourceUrl)}
            target="_blank"
            rel="noopener noreferrer"
            title={sourceLinkTitle(plugin.source.commit)}
            className="text-primary hover:underline text-sm"
          >
            Source
          </a>
        )}
        {sanitizeUrl(plugin.homepage) && (
          <a
            href={sanitizeUrl(plugin.homepage)}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline text-sm"
          >
            Homepage
          </a>
        )}
      </div>
      {plugin.author && (
        <div className="text-sm text-muted-foreground mb-4">
          By {plugin.author}
        </div>
      )}
      {plugin.keywords && plugin.keywords.length > 0 && (
        <div className="flex gap-2 flex-wrap mb-6">
          {/* Keywords come straight from the manifest, unlike contained
              skills/servers below which are keyed on unique fields — dedupe
              here since a repeated keyword would otherwise collide on key. */}
          {[...new Set(plugin.keywords)].map((keyword) => (
            <span
              key={keyword}
              className="text-xs px-2 py-0.5 rounded-full border border-border bg-muted/30 text-muted-foreground"
            >
              {keyword}
            </span>
          ))}
        </div>
      )}

      <ContainedComponents
        skills={plugin.containedSkills}
        mcpServers={plugin.containedMcpServers}
      />

      <div>
        <h3 className="text-base font-semibold mb-3">
          Approvals ({plugin.approvals.length})
        </h3>
        {plugin.approvals.map((approval, i) => (
          <ApprovalCard
            key={i}
            approval={approval}
            org={getOrg(approval.organizationId)}
            getTool={getTool}
            approvedTitle={(org) => `Approved by ${org.name}`}
          />
        ))}
      </div>

      <InstallOptions
        plugin={plugin}
        options={pluginInstallOptions(
          plugin,
          new URL(import.meta.env.BASE_URL, window.location.origin).href,
          (orgId) => getOrg(orgId)?.name ?? orgId,
        )}
      />
      <ApmPointer plugin={plugin} getOrg={getOrg} />
    </div>
  );
}

// APM gets no tab of its own: it installs a plugin from an organization's
// marketplace, which that organization's page sets up once for all of its
// plugins. An organization in `publishedMarketplaces` has a marketplace file
// listing this plugin, and so a policy and the "Use with APM" block.
function ApmPointer({
  plugin,
  getOrg,
}: {
  plugin: Plugin;
  getOrg: (id: string) => Organization | undefined;
}) {
  const orgIds = [
    ...new Set((plugin.publishedMarketplaces ?? []).map((m) => m.orgId)),
  ];
  if (orgIds.length === 0) return null;
  return (
    <p className="mt-6 text-xs text-muted-foreground">
      With APM, install this plugin from an organization&apos;s marketplace. Use
      with APM:{" "}
      {orgIds.map((orgId, i) => (
        <span key={orgId}>
          {i > 0 && ", "}
          <Link
            to={apmBlockLink(orgId)}
            className="text-primary hover:underline"
          >
            {getOrg(orgId)?.name ?? orgId}
          </Link>
        </span>
      ))}
    </p>
  );
}

type InstallTool = PluginInstallOption["tool"];

// The registry CLI's command first, since one command covers every tool: it
// asks which to install into. Then every tool's own way to install the plugin,
// for anyone who'd rather not run the CLI, one tab per tool in the order
// pluginInstallOptions gives, so the page shows one tool at a time rather than
// all of them stacked. A tool with several options (Claude Code, once per
// organization marketplace) shows them all in its tab. A tool that can't
// install the plugin keeps its tab, marked, with the reason inside; those
// come last in the order given, so the first tab, the one open, is a tool
// that can.
function InstallOptions({
  plugin,
  options,
}: {
  plugin: Plugin;
  options: PluginInstallOption[];
}) {
  const tabs = [...new Set(options.map((option) => option.tool))].map(
    (tool) => {
      const own = options.filter((option) => option.tool === tool);
      return {
        key: tool,
        label: own[0].label,
        unavailable: own.every((option) => "unavailable" in option),
      };
    },
  );
  const [selected, setSelected] = useState<InstallTool | undefined>();
  const active = (tabs.find((tab) => tab.key === selected) ?? tabs[0]).key;
  return (
    <div className="mt-6">
      <h3 className="text-base font-semibold mb-1">Install</h3>
      <AgentPluginIssues plugin={plugin} />
      <InstallFromCli
        className="mt-3 mb-6"
        label="Install with the AI Registry CLI"
        lead="Asks which of your tools to install into, then installs the approved commit into each."
        command={registryCliPluginCommand(plugin)}
      />
      <p className="text-sm font-medium text-muted-foreground mb-1">
        Or follow a tool&apos;s own instructions
      </p>
      <div className="mb-4 border-b border-border">
        <TabButtons tabs={tabs} active={active} onSelect={setSelected} />
      </div>
      <div className="space-y-4">
        {options
          .filter((option) => option.tool === active)
          .map((option, i) => (
            <InstallOption key={i} option={option} />
          ))}
      </div>
    </div>
  );
}

// That a plugin isn't an Agent Plugin, and why, as consolidation reported it,
// above the install tabs, since what it changes is which tools are offered.
// It says which tools are offered, not that the plugin is risky: the plugin is
// approved either way. Shown only for a plugin known not to conform: an older
// feed without the verdict shows nothing, since there it's unknown.
function AgentPluginIssues({ plugin }: { plugin: Plugin }) {
  if (plugin.isAgentPlugin !== false) return null;
  const issues = plugin.agentPluginIssues ?? [];
  return (
    <div className="mt-2 mb-2 rounded-lg border border-warning/20 bg-warning-bg px-4 py-3 text-sm">
      <div className="flex items-center gap-2 font-medium text-warning mb-2">
        <CircleAlert className="h-4 w-4 flex-shrink-0" aria-hidden />
        Not an Agent Plugin
      </div>
      <p className="text-card-foreground">
        This plugin doesn&apos;t conform to the{" "}
        <a
          href="https://agent-plugins.org"
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary hover:underline"
        >
          Agent Plugins specification
        </a>
        , so install instructions are given only for the tools below.
      </p>
      {issues.length > 0 && (
        <ul className="mt-2 list-disc pl-5 space-y-1 text-card-foreground">
          {issues.map((issue, i) => (
            <li key={i} className="break-words">
              {issue}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// One option's instructions in one card, so its steps read as a sequence and
// not as separate sections: a numbered copy box per step, with warnings under
// the last one, or, marked the way its tab is, the reason the tool can't
// install the approved revision.
function InstallOption({ option }: { option: PluginInstallOption }) {
  if ("unavailable" in option) {
    return (
      <div className="border border-border rounded-lg p-4">
        <p className="flex gap-2 text-xs text-muted-foreground">
          <CircleAlert className="h-4 w-4 flex-shrink-0" aria-hidden />
          <span>{withCode(option.unavailable)}</span>
        </p>
      </div>
    );
  }
  const warnings =
    option.warnings.length > 0 ? (
      <>
        {option.warnings.map((warning, i) => (
          <span key={i} className="block mt-2 first:mt-0">
            {withCode(warning)}
          </span>
        ))}
      </>
    ) : undefined;
  const numbered = option.steps.length > 1;
  return (
    <div className="border border-border rounded-lg p-4 space-y-4">
      {option.steps.map((step, i) => (
        <InstallFromCli
          key={i}
          className=""
          label={numbered ? `Step ${i + 1}` : ""}
          lead={stepLead(step)}
          command={step.value}
          note={i === option.steps.length - 1 ? warnings : undefined}
        />
      ))}
    </div>
  );
}

function stepLead(step: InstallStep): React.ReactNode {
  if (step.kind === "command") return step.lead;
  if (step.kind === "install") {
    return <>In {step.app}, install this plugin from that marketplace:</>;
  }
  return (
    <>
      In {step.app}, open <strong>{step.action}</strong> and paste:
    </>
  );
}

// Renders the backtick-marked spans of an option's prose as code.
function withCode(text: string): React.ReactNode {
  return text
    .split("`")
    .map((part, i) => (i % 2 === 1 ? <code key={i}>{part}</code> : part));
}

// Read-only for now — a future cross-link pass can match these by id against
// standalone SkillEntry/McpEntry entries and swap the plain text below for
// links to their registry detail pages.
function ContainedComponents({
  skills,
  mcpServers,
}: {
  skills: ContainedSkill[];
  mcpServers: ContainedMcpServer[];
}) {
  if (skills.length === 0 && mcpServers.length === 0) return null;

  return (
    <div className="mb-6">
      <h3 className="text-base font-semibold mb-3">Contains</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {skills.length > 0 && (
          <div className="bg-background border border-border rounded-lg p-3">
            <div className="text-sm font-medium text-muted-foreground mb-2">
              Skills ({skills.length})
            </div>
            <ul className="space-y-1">
              {skills.map((skill) => (
                <li key={skill.path} className="text-sm">
                  <span className="font-medium">{skill.name}</span>
                  {skill.description && (
                    <span className="text-muted-foreground">
                      {" "}
                      — {skill.description}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        {mcpServers.length > 0 && (
          <div className="bg-background border border-border rounded-lg p-3">
            <div className="text-sm font-medium text-muted-foreground mb-2">
              MCP servers ({mcpServers.length})
            </div>
            <ul className="space-y-1">
              {mcpServers.map((server) => (
                <li key={server.name} className="text-sm">
                  <span className="font-medium">{server.name}</span>
                  {server.transport && (
                    <span className="text-muted-foreground">
                      {" "}
                      ({server.transport})
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
