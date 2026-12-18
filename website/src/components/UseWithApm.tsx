import { useEffect, useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import { APM_BLOCK_ID, type ApmSetup } from "../apmSetup";
import { InstallFromCli } from "./InstallFromCli";

/**
 * How an APM user installs only what one organization approved: the
 * organization's marketplace declared in `apm.yml`, then its policy at install
 * and in CI. Sits next to the Claude Code marketplace command on the
 * organization page and reuses its copy box.
 *
 * What it says APM enforces is the short form of the policy file's own header
 * (`header` in src/apm-policy-output.ts) and of /docs/apm: a rule that changes
 * there changes here.
 *
 * A plugin page links here with `apmBlockLink`. The block renders only once
 * the organization's data has loaded, after the browser gave up on the
 * fragment, so it scrolls itself into view.
 */
export function UseWithApm({
  setup,
  orgName,
  inferred,
}: {
  setup: ApmSetup;
  orgName: string;
  // An inferred organization approved nothing: its files list what the
  // registry inferred for it.
  inferred?: boolean;
}) {
  const block = useRef<HTMLDivElement>(null);
  const { hash, key } = useLocation();
  useEffect(() => {
    if (hash === `#${APM_BLOCK_ID}`) block.current?.scrollIntoView();
  }, [hash, key]);

  const basis = inferred ? `listed for ${orgName}` : `${orgName} approved`;
  return (
    <div id={APM_BLOCK_ID} ref={block} className="scroll-mt-24">
      <span className="text-sm font-medium text-muted-foreground">
        Use with APM
      </span>
      <InstallFromCli
        label=""
        className="mt-2"
        command={setup.apmYml}
        lead={
          <>
            Add to your project's <code>apm.yml</code>, with any plugin from
            this marketplace as the dependency.
            {setup.copilotTarget &&
              " APM installs an Agent Plugin for the Copilot target only."}
          </>
        }
      />
      <InstallFromCli
        label=""
        className="mt-4"
        command={setup.installCommand}
        lead="Install under the policy:"
      />
      <InstallFromCli
        label=""
        className="mt-4"
        command={setup.auditCommand}
        lead="Check it in CI:"
      />
      <InstallFromCli
        label=""
        className="mt-4"
        command={setup.policySourceCommand}
        lead="Or set the policy once, in place of --policy on each command (APM 0.42.0 and later):"
      />
      <p className="mt-2 text-xs text-muted-foreground">
        APM then installs a plugin from this marketplace at the commit the
        registry verified, and blocks a skill, plugin or MCP server that isn't
        among what {basis}. It doesn't pin a direct git install, doesn't check
        which registry an MCP server comes from, and doesn't check the MCP
        servers inside an Agent Plugin.{" "}
        <Link to="/docs/apm" className="text-primary hover:underline">
          How this works with APM
        </Link>
      </p>
    </div>
  );
}
