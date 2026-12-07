import { ArrowLeft } from "lucide-react";
import type {
  DockerKit,
  SandboxEntry,
  SandboxExtension,
  SandboxExtensionApproval,
  Organization,
  Tool,
} from "../types";
import { sanitizeUrl } from "../sanitize";
import { orgBadge } from "../orgBadge";
import { sourceTreeUrl } from "../cliSource";
import { sourceLinkTitle } from "../approvedTarget";
import { enclaveCommand } from "../enclaveCommand";
import {
  SBX_BUILT_IN_AGENTS,
  dockerHubUrl,
  sbxMixinCommand,
  sbxRunCommand,
} from "../sbxCommand";
import { InstallFromCli } from "./InstallFromCli";
import { ApprovedTarget } from "./ApprovedTarget";

// Two vocabularies name the same thing: the spec says kind, Enclave's CLI and
// docs say tools and features. Spell the mapping out once, in the metadata row
// alongside the ref and hash, so a reader arriving from either side can follow
// the install command below.
const KIND_LABEL: Record<SandboxExtension["kind"], string> = {
  sandbox: "tool extension (kind: sandbox)",
  mixin: "feature extension (kind: mixin)",
};

// A Docker kit's kinds keep their own names: workloads are listed with the
// tool extensions and mixins with the features, but `sbx` says workload.
const KIT_KIND_LABEL: Record<DockerKit["kind"], string> = {
  workload: "Docker Sandbox Kit workload",
  mixin: "Docker Sandbox Kit mixin",
};

export function SandboxExtensionDetail({
  extension,
  getOrg,
  getTool,
  onBack,
  generatedAt,
}: {
  extension: SandboxEntry;
  getOrg: (id: string) => Organization | undefined;
  getTool: (id: string) => Tool | undefined;
  onBack: () => void;
  generatedAt?: string;
}) {
  return extension.format === "docker-kit-v3" ? (
    <DockerKitDetail
      kit={extension}
      getOrg={getOrg}
      getTool={getTool}
      onBack={onBack}
      generatedAt={generatedAt}
    />
  ) : (
    <EnclaveExtensionDetail
      extension={extension}
      getOrg={getOrg}
      getTool={getTool}
      onBack={onBack}
      generatedAt={generatedAt}
    />
  );
}

function DockerKitDetail({
  kit,
  getOrg,
  getTool,
  onBack,
  generatedAt,
}: {
  kit: DockerKit;
  getOrg: (id: string) => Organization | undefined;
  getTool: (id: string) => Tool | undefined;
  onBack: () => void;
  generatedAt?: string;
}) {
  const hubUrl = sanitizeUrl(dockerHubUrl(kit.source.image));
  const runCommand = sbxRunCommand(kit);
  const mixinCommand = sbxMixinCommand(kit);
  const pinnedNote = `Pinned to the digest ${kit.source.tag} pointed to when the registry was last built, which is the build approved here. sbx mounts the current directory as the workspace.`;

  return (
    <DetailFrame
      title={kit.name}
      description={kit.description}
      approvals={kit.approvals}
      getOrg={getOrg}
      getTool={getTool}
      onBack={onBack}
      meta={
        <>
          <span className="text-muted-foreground font-mono text-xs">
            {kit.sandboxExtensionId}
          </span>
          <span className="text-muted-foreground text-xs">
            {KIT_KIND_LABEL[kit.kind]}
          </span>
          {kit.version && (
            <span className="text-muted-foreground text-xs">
              Version {kit.version}
            </span>
          )}
          {kit.requires && kit.requires.length > 0 && (
            <span className="text-muted-foreground text-xs">
              Requires: {kit.requires.join(", ")}
            </span>
          )}
          <ApprovedTarget entry={kit} generatedAt={generatedAt} />
          <span
            className="text-muted-foreground text-xs font-mono break-all"
            title={`The image index digest ${kit.source.image}:${kit.source.tag} resolved to when the registry was last built`}
          >
            Digest: {kit.source.digest}
          </span>
          {hubUrl && (
            <a
              href={hubUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={`${kit.source.image} on Docker Hub`}
              className="text-primary hover:underline text-sm"
            >
              Docker Hub
            </a>
          )}
        </>
      }
    >
      {runCommand && (
        <InstallFromCli
          label="Run with sbx"
          command={runCommand}
          note={pinnedNote}
        />
      )}
      {mixinCommand && (
        <InstallFromCli
          label="Add to an agent with sbx"
          command={mixinCommand.command}
          lead={
            mixinCommand.agent
              ? `This mixin requires ${mixinCommand.agent}, so the command runs that agent with the mixin added.`
              : `A mixin is added to an agent rather than run on its own. Replace <agent> with the agent to run it with, one of sbx's built-in agents: ${SBX_BUILT_IN_AGENTS.join(", ")}.${kit.requires?.length ? " Check it meets the mixin's requirements above." : ""}`
          }
          note={pinnedNote}
        />
      )}
    </DetailFrame>
  );
}

function EnclaveExtensionDetail({
  extension,
  getOrg,
  getTool,
  onBack,
  generatedAt,
}: {
  extension: SandboxExtension;
  getOrg: (id: string) => Organization | undefined;
  getTool: (id: string) => Tool | undefined;
  onBack: () => void;
  generatedAt?: string;
}) {
  const sourceUrl = sourceTreeUrl(extension.source);
  const installCommand = enclaveCommand(extension);

  return (
    <DetailFrame
      title={extension.name}
      description={extension.description}
      approvals={extension.approvals}
      getOrg={getOrg}
      getTool={getTool}
      onBack={onBack}
      meta={
        <>
          <span className="text-muted-foreground font-mono text-xs">
            {extension.sandboxExtensionId}
          </span>
          <span className="text-muted-foreground text-xs">
            Sandbox {KIND_LABEL[extension.kind]}
          </span>
          <ApprovedTarget entry={extension} generatedAt={generatedAt} />
          <span className="text-muted-foreground text-xs">
            Hash: {extension.contentHash}
          </span>
          {sanitizeUrl(sourceUrl) && (
            <a
              href={sanitizeUrl(sourceUrl)}
              target="_blank"
              rel="noopener noreferrer"
              title={sourceLinkTitle(extension.source.commit)}
              className="text-primary hover:underline text-sm"
            >
              Source
            </a>
          )}
        </>
      }
    >
      {installCommand && (
        <InstallFromCli
          label="Install in Enclave"
          command={installCommand}
          note={
            extension.source.ref
              ? undefined
              : "Without --ref, Enclave follows the repository's default branch, and later updates follow it too."
          }
        />
      )}
    </DetailFrame>
  );
}

// The parts every sandbox entry's page shares: back link, title, the
// metadata row, approvals, and the install box last.
function DetailFrame({
  title,
  description,
  meta,
  approvals,
  getOrg,
  getTool,
  onBack,
  children,
}: {
  title: string;
  description: string;
  meta: React.ReactNode;
  approvals: SandboxExtensionApproval[];
  getOrg: (id: string) => Organization | undefined;
  getTool: (id: string) => Tool | undefined;
  onBack: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="bg-card border border-primary/50 rounded-xl p-6 shadow-md">
      <button
        className="inline-flex items-center gap-1 text-sm text-primary hover:underline mb-4"
        onClick={onBack}
      >
        <ArrowLeft className="h-4 w-4" />
        Back to list
      </button>
      <h2 className="text-xl font-bold mb-1">{title}</h2>
      <p className="text-muted-foreground mb-4">{description}</p>
      <div className="flex gap-3 mb-6 flex-wrap items-center text-sm">
        {meta}
      </div>

      <div>
        <h3 className="text-base font-semibold mb-3">
          Approvals ({approvals.length})
        </h3>
        {approvals.map((approval, i) => (
          <SandboxExtensionApprovalCard
            key={i}
            approval={approval}
            org={getOrg(approval.organizationId)}
            getTool={getTool}
          />
        ))}
      </div>

      {children}
    </div>
  );
}

// Its own card rather than the shared ApprovalCard: installConfigs only name
// tools, with no installUrl or config, so the card lists the tools by name, as
// the skill detail does, and nothing else.
function SandboxExtensionApprovalCard({
  approval,
  org,
  getTool,
}: {
  approval: SandboxExtensionApproval;
  org: Organization | undefined;
  getTool: (id: string) => Tool | undefined;
}) {
  const tools = approval.installConfigs.flatMap(
    (config) => getTool(config.tool) ?? [],
  );
  const badge = orgBadge(org, {
    fallbackId: approval.organizationId,
    approvedTitle: org
      ? `Approved by ${org.name}`
      : "Approved by this organization",
  });
  return (
    <div className="bg-background border border-border rounded-lg p-4 mb-3">
      <div className="flex items-center gap-2 text-sm flex-wrap">
        <span
          className={`inline-flex text-xs px-2 py-0.5 rounded-full border bg-primary/10 text-primary border-primary/20 cursor-help ${
            badge.inferred ? "border-dashed" : ""
          }`}
          title={badge.title}
        >
          {badge.text}
        </span>
        <span className="text-muted-foreground">Approved: {approval.date}</span>
      </div>
      {tools.map((tool) => (
        <div
          key={tool.id}
          className="mt-2 p-3 bg-card border border-border rounded-md text-sm"
        >
          <div className="font-medium text-muted-foreground">
            Tool: {tool.name}
          </div>
        </div>
      ))}
    </div>
  );
}
