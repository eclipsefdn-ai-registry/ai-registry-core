import type { SandboxEntry, Organization } from "../types";
import { ArtifactList } from "./ArtifactList";

const BADGE =
  "text-xs px-2 py-0.5 rounded-full border border-border bg-muted/30 text-muted-foreground";

export function SandboxExtensionList({
  extensions,
  emptyLabel,
  getOrg,
  onSelect,
}: {
  extensions: SandboxEntry[];
  emptyLabel: string;
  getOrg: (id: string) => Organization | undefined;
  onSelect: (id: string) => void;
}) {
  return (
    <ArtifactList
      items={extensions}
      getId={(extension) => extension.sandboxExtensionId}
      getOrg={getOrg}
      onSelect={onSelect}
      emptyLabel={emptyLabel}
      approvedTitle={(org) => `Approved by ${org.name}`}
      renderBadge={(extension) =>
        extension.format === "docker-kit-v3" ? (
          <span
            className={BADGE}
            title={`A Docker Sandbox Kit ${extension.kind}, approved as the published image ${extension.source.image}`}
          >
            Docker Sandbox Kit
          </span>
        ) : extension.source.ref ? (
          <span
            className={BADGE}
            title={`Approved at ${extension.source.ref} rather than the default branch`}
          >
            {extension.source.ref}
          </span>
        ) : null
      }
    />
  );
}
