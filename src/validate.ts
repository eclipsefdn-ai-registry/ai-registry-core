import Ajv from "ajv";
import addFormats from "ajv-formats";
import {
  readFileSync,
  readdirSync,
  existsSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { execSync } from "node:child_process";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { lookupServer, registryStatusWarning } from "./anthropic-registry.js";
import { isGlobPattern, resolveSkillPaths } from "./skill-source.js";
import { fetchAgentCard } from "./agent-source.js";
import {
  deriveToolConfig,
  toolServerKey,
} from "./mcp-config-templates/registry.js";
import type { GenericMcpConfig } from "./mcp-config-templates/types.js";
import { groupCollidingServers, type KeyedServer } from "./server-key.js";
// Type-only, so it is erased at runtime and creates no import cycle with
// consolidate.ts (which imports this module).
import type {
  InstallConfig,
  SandboxEntry,
  SandboxExtensionApprovalData,
} from "./consolidate.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

const ajv = new Ajv.default({ allErrors: true });
addFormats.default(ajv);

function loadSchema(name: string): object {
  const schemaPath = resolve(__dirname, `../schemas/${name}`);
  return JSON.parse(readFileSync(schemaPath, "utf-8")) as object;
}

const validateOrg = ajv.compile(loadSchema("organization.schema.json"));
// Must compile before mcp-approval.schema.json: that schema $refs this one by
// its $id, and ajv resolves $refs against schemas already registered in the
// instance (compile() registers as a side effect for any schema with an $id).
// Nothing calls the root config schema directly — validateApproval already
// covers it via that $ref — so the compiled validator itself is discarded.
ajv.compile(loadSchema("mcp-server-config.schema.json"));
const validateAppr = ajv.compile(loadSchema("mcp-approval.schema.json"));
const validateSkillAppr = ajv.compile(loadSchema("skill-approval.schema.json"));
const validatePluginAppr = ajv.compile(
  loadSchema("plugin-approval.schema.json"),
);
const validateAgentAppr = ajv.compile(loadSchema("agent-approval.schema.json"));
const validateMarketplaceAppr = ajv.compile(
  loadSchema("marketplace-approval.schema.json"),
);
const validateSandboxExtensionAppr = ajv.compile(
  loadSchema("sandbox-extension-approval.schema.json"),
);

// --- Types ---

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export interface ApprovalData {
  serverId: string;
  date: string;
  version?: string;
  config?: GenericMcpConfig;
  installConfigs?: Pick<InstallConfig, "tool" | "config">[];
}

export interface ApprovalEntry {
  file: string;
  data: ApprovalData;
}

export interface SkillApprovalData {
  skillId: string;
  date: string;
  source: { url: string; path?: string | string[]; ref?: string };
  installConfigs?: { tool: string; installUrl?: string }[];
}

export interface SkillApprovalEntry {
  file: string;
  data: SkillApprovalData;
}

export interface PluginApprovalData {
  pluginId: string;
  date: string;
  source: { url: string; path?: string; ref?: string };
  installConfigs?: {
    tool: string;
    installUrl?: string;
    config?: Record<string, unknown>;
    instructions?: string;
  }[];
}

export interface PluginApprovalEntry {
  file: string;
  data: PluginApprovalData;
}

export interface AgentApprovalData {
  agentId: string;
  date: string;
  source: { url: string };
  installConfigs?: {
    tool: string;
    installUrl?: string;
    config?: Record<string, unknown>;
    instructions?: string;
  }[];
}

export interface AgentApprovalEntry {
  file: string;
  data: AgentApprovalData;
}

export interface MarketplaceApprovalData {
  date: string;
  source: { url: string; format: string; path?: string };
}

export interface MarketplaceApprovalEntry {
  file: string;
  data: MarketplaceApprovalData;
}

export type { SandboxExtensionApprovalData };

export interface SandboxExtensionApprovalEntry {
  file: string;
  data: SandboxExtensionApprovalData;
}

export interface VendorValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  organization?: {
    id: string;
    tools: { id: string }[];
    raw: unknown;
  };
  approvals: ApprovalEntry[];
  skillApprovals: SkillApprovalEntry[];
  pluginApprovals: PluginApprovalEntry[];
  agentApprovals: AgentApprovalEntry[];
  marketplaceApprovals: MarketplaceApprovalEntry[];
  sandboxExtensionApprovals: SandboxExtensionApprovalEntry[];
}

// A VendorValidationResult with no organization and no collected approvals —
// every early-return failure case in validateVendorFiles is exactly this
// shape plus its own `errors` array, so building it in one place means a
// sixth approval type never means a seventh copy of this literal.
export function emptyResult(errors: string[]): VendorValidationResult {
  return {
    valid: false,
    errors,
    warnings: [],
    approvals: [],
    skillApprovals: [],
    pluginApprovals: [],
    agentApprovals: [],
    marketplaceApprovals: [],
    sandboxExtensionApprovals: [],
  };
}

// --- Schema validation ---

function formatErrors(validate: typeof validateOrg): string[] {
  return (validate.errors ?? []).map(
    (e) => `${e.instancePath || "/"}: ${e.message ?? "unknown error"}`,
  );
}

export function validateOrganization(data: unknown): ValidationResult {
  const valid = validateOrg(data);
  return {
    valid: !!valid,
    errors: valid ? [] : formatErrors(validateOrg),
  };
}

// HTTP header names are case-insensitive, so two entries in the generic
// config's `headers` that differ only in case are one header carrying two
// values — a config no consumer can honour. JSON Schema can't express this
// (it has no way to compare property names to each other), and a transform
// can only pick one and silently drop or duplicate the rest, so it's caught
// here: once, for every tool, instead of once per transform. It also covers
// consumers reading `genericConfig` straight off the API, which no transform
// runs for at all.
function checkGenericConfigHeaders(data: unknown): string[] {
  const headers = (data as { config?: { headers?: Record<string, string> } })
    .config?.headers;
  if (!headers) return [];

  const errors: string[] = [];
  const firstSpelling = new Map<string, string>();
  for (const name of Object.keys(headers)) {
    const seen = firstSpelling.get(name.toLowerCase());
    if (seen === undefined) {
      firstSpelling.set(name.toLowerCase(), name);
    } else {
      errors.push(
        `config.headers: "${seen}" and "${name}" are the same HTTP header (names are case-insensitive) — keep only one`,
      );
    }
  }
  return errors;
}

export function validateApproval(data: unknown): ValidationResult {
  if (!validateAppr(data)) {
    return { valid: false, errors: formatErrors(validateAppr) };
  }
  const errors = checkGenericConfigHeaders(data);
  return { valid: errors.length === 0, errors };
}

export function validateSkillApproval(data: unknown): ValidationResult {
  const valid = validateSkillAppr(data);
  return {
    valid: !!valid,
    errors: valid ? [] : formatErrors(validateSkillAppr),
  };
}

export function validatePluginApproval(data: unknown): ValidationResult {
  const valid = validatePluginAppr(data);
  return {
    valid: !!valid,
    errors: valid ? [] : formatErrors(validatePluginAppr),
  };
}

export function validateAgentApproval(data: unknown): ValidationResult {
  const valid = validateAgentAppr(data);
  return {
    valid: !!valid,
    errors: valid ? [] : formatErrors(validateAgentAppr),
  };
}

export function validateMarketplaceApproval(data: unknown): ValidationResult {
  const valid = validateMarketplaceAppr(data);
  return {
    valid: !!valid,
    errors: valid ? [] : formatErrors(validateMarketplaceAppr),
  };
}

export function validateSandboxExtensionApproval(
  data: unknown,
): ValidationResult {
  const valid = validateSandboxExtensionAppr(data);
  return {
    valid: !!valid,
    errors: valid ? [] : formatErrors(validateSandboxExtensionAppr),
  };
}

export function checkToolIds(
  approval: { installConfigs?: { tool: string }[] },
  toolIds: Set<string>,
): string[] {
  const errors: string[] = [];
  for (const ic of approval.installConfigs ?? []) {
    if (ic.tool && !toolIds.has(ic.tool)) {
      errors.push(`tool "${ic.tool}" not found in organization.json`);
    }
  }
  return errors;
}

// Checked separately from validateVendorData (which has no knowledge of
// other vendors): only the vendor-local CLI entry point calls this, since it
// alone knows to load vendors.json. A vendor trusting an org id that isn't
// registered fails their own validation — the central consolidation build
// only warns and skips it (see resolveSkillTrust's caller in consolidate.ts)
// so one vendor's bad reference doesn't fail the shared build for everyone.
export function checkTrustedOrgIds(
  trusts: { org: string }[] | undefined,
  knownOrgIds: Set<string>,
): string[] {
  const errors: string[] = [];
  for (const trust of trusts ?? []) {
    if (!knownOrgIds.has(trust.org)) {
      errors.push(
        `trusts unknown organization "${trust.org}" (not registered in vendors.json)`,
      );
    }
  }
  return errors;
}

// Shared validate-dedupe-warn-check loop behind the MCP, Plugin, and Agent
// approval blocks below (Skill approvals keep their own bespoke loop — they
// have extra glob/multi-path rules that don't fit this shape).
interface SimpleApprovalConfig<D> {
  validate: (data: unknown) => ValidationResult;
  getId: (data: D) => string;
  idLabel: string; // e.g. "serverId", "pluginId", "agentId" — for message text
}

export function validateSimpleApprovals<D>(
  entries: { file: string; data: unknown }[],
  config: SimpleApprovalConfig<D>,
  toolIds: Set<string>,
  result: VendorValidationResult,
): { file: string; data: D }[] {
  const accepted: { file: string; data: D }[] = [];
  const seenIds = new Set<string>();
  for (const { file, data } of entries) {
    const validation = config.validate(data);
    if (!validation.valid) {
      result.valid = false;
      result.errors.push(`${file}: ${validation.errors.join(", ")}`);
      continue;
    }

    const parsed = data as D;
    const id = config.getId(parsed);

    if (seenIds.has(id)) {
      result.valid = false;
      result.errors.push(
        `${file}: duplicate approval for ${config.idLabel} "${id}"`,
      );
      continue;
    }
    seenIds.add(id);

    const expectedFilename = id.replace(/\//g, "--") + ".json";
    if (file !== expectedFilename) {
      result.warnings.push(
        `${file} — filename should be "${expectedFilename}"`,
      );
    }

    const toolErrors = checkToolIds(
      parsed as { installConfigs?: { tool: string }[] },
      toolIds,
    );
    for (const e of toolErrors) {
      result.valid = false;
      result.errors.push(`${file}: ${e}`);
    }

    accepted.push({ file, data: parsed });
  }
  return accepted;
}

// Two of a vendor's own approvals giving the same server key for one of its
// tools: a client installing one overwrites the other, and the vendor can
// always fix it. A derived config's key is what the tool's transform gives
// for the approval's own generic config, the same derivation consolidation makes.
// One with no generic config of its own is derived from another vendor's at
// consolidation, which this vendor can't see, so consolidation's own
// collision check covers it. A tool whose format core doesn't know isn't
// checked, see toolServerKey.
export function checkServerKeyCollisions(approvals: ApprovalEntry[]): string[] {
  const files = new Map<string, string>();
  const servers: KeyedServer[] = [];
  for (const { file, data } of approvals) {
    files.set(data.serverId, file);
    const generic = data.config;
    for (const cfg of data.installConfigs ?? []) {
      const config =
        cfg.config === "derived"
          ? generic && deriveToolConfig(cfg.tool, data.serverId, generic)
          : cfg.config;
      const key = toolServerKey(cfg.tool, config);
      if (key) servers.push({ tool: cfg.tool, key, serverId: data.serverId });
    }
  }
  return groupCollidingServers(servers).map(
    ({ tool, key, serverIds }) =>
      `server key "${key}" for tool "${tool}" is used by more than one approval: ${serverIds.map((id) => `${id} (${files.get(id)})`).join(", ")} — set a different serverKey on the generic config, or rename the key in the hand-written config`,
  );
}

// --- Core validation (pure, testable) ---

export interface ValidateVendorDataOptions {
  expectedVendorId?: string;
  skillApprovals?: SkillApprovalEntry[];
  pluginApprovals?: PluginApprovalEntry[];
  agentApprovals?: AgentApprovalEntry[];
  marketplaceApprovals?: MarketplaceApprovalEntry[];
  sandboxExtensionApprovals?: SandboxExtensionApprovalEntry[];
}

/**
 * Validate vendor data. Pure function — no I/O.
 * Takes parsed org data and approval entries, returns validation result.
 */
export function validateVendorData(
  orgData: unknown,
  approvals: ApprovalEntry[],
  options: ValidateVendorDataOptions = {},
): VendorValidationResult {
  const {
    expectedVendorId,
    skillApprovals = [],
    pluginApprovals = [],
    agentApprovals = [],
    marketplaceApprovals = [],
    sandboxExtensionApprovals = [],
  } = options;
  const result: VendorValidationResult = {
    valid: true,
    errors: [],
    warnings: [],
    approvals: [],
    skillApprovals: [],
    pluginApprovals: [],
    agentApprovals: [],
    marketplaceApprovals: [],
    sandboxExtensionApprovals: [],
  };

  const orgResult = validateOrganization(orgData);
  if (!orgResult.valid) {
    result.valid = false;
    result.errors.push(`organization.json: ${orgResult.errors.join(", ")}`);
    return result;
  }

  const org = orgData as {
    id: string;
    tools?: { id: string }[];
    trusts?: { org: string }[];
  };
  if (expectedVendorId && org.id !== expectedVendorId) {
    result.valid = false;
    result.errors.push(
      `organization.json id "${org.id}" does not match vendor id "${expectedVendorId}" from vendors.json`,
    );
    return result;
  }

  const orgTools = org.tools ?? [];
  result.organization = { id: org.id, tools: orgTools, raw: orgData };

  const toolIds = new Set<string>();
  for (const tool of orgTools) {
    if (toolIds.has(tool.id)) {
      result.valid = false;
      result.errors.push(`organization.json: duplicate tool ID "${tool.id}"`);
    }
    toolIds.add(tool.id);
  }

  const seenTrustedOrgs = new Set<string>();
  for (const trust of org.trusts ?? []) {
    if (seenTrustedOrgs.has(trust.org)) {
      result.valid = false;
      result.errors.push(
        `organization.json: duplicate trust entry for organization "${trust.org}"`,
      );
    }
    if (trust.org === org.id) {
      result.valid = false;
      result.errors.push(
        `organization.json: cannot trust itself ("${org.id}")`,
      );
    }
    seenTrustedOrgs.add(trust.org);
  }

  result.approvals = validateSimpleApprovals(
    approvals,
    {
      validate: validateApproval,
      getId: (d: ApprovalData) => d.serverId,
      idLabel: "serverId",
    },
    toolIds,
    result,
  );
  for (const e of checkServerKeyCollisions(result.approvals)) {
    result.valid = false;
    result.errors.push(e);
  }

  // Skill approvals
  const seenSkillIds = new Set<string>();
  for (const { file, data } of skillApprovals) {
    const skillResult = validateSkillApproval(data);
    if (!skillResult.valid) {
      result.valid = false;
      result.errors.push(`${file}: ${skillResult.errors.join(", ")}`);
      continue;
    }

    const skill = data as SkillApprovalData;

    // Multi-path: skillId must be a prefix (no /)
    const isMultiPath =
      Array.isArray(skill.source.path) ||
      (typeof skill.source.path === "string" &&
        isGlobPattern(skill.source.path));
    if (isMultiPath && skill.skillId.includes("/")) {
      result.valid = false;
      result.errors.push(
        `${file}: skillId "${skill.skillId}" must not contain "/" when using multi-path source (it acts as a prefix)`,
      );
      continue;
    }

    // Each literal path becomes <skillId>/<its last segment>, so two ending in
    // the same folder name would publish one skill and drop the other. Globs
    // only show what they expand to at consolidation, which settles a clash
    // there (settleDuplicateIds).
    if (Array.isArray(skill.source.path)) {
      const names = skill.source.path
        .filter((p) => !isGlobPattern(p))
        .map((p) => p.split("/").pop()!);
      const clash = names.find((name, i) => names.indexOf(name) !== i);
      if (clash) {
        result.valid = false;
        result.errors.push(
          `${file}: source.path lists more than one path ending in "${clash}", which would expand to the same skillId`,
        );
        continue;
      }
    }

    // Multi-path sources expand into multiple skills, so a single explicit
    // installUrl cannot apply to all of them. Auto-generation via the tool's
    // skillInstallUrlPrefix is required instead.
    if (isMultiPath) {
      const explicit = (skill.installConfigs ?? []).find((ic) => ic.installUrl);
      if (explicit) {
        result.valid = false;
        result.errors.push(
          `${file}: installConfig for tool "${explicit.tool}" sets an explicit installUrl, which is not allowed with a multi-path source (it expands to multiple skills; rely on the tool's skillInstallUrlPrefix instead)`,
        );
        continue;
      }
    }

    if (seenSkillIds.has(skill.skillId)) {
      result.valid = false;
      result.errors.push(
        `${file}: duplicate approval for skillId "${skill.skillId}"`,
      );
      continue;
    }
    seenSkillIds.add(skill.skillId);

    const expectedFilename = skill.skillId.replace(/\//g, "--") + ".json";
    if (file !== expectedFilename) {
      result.warnings.push(
        `${file} — filename should be "${expectedFilename}"`,
      );
    }

    const toolErrors = checkToolIds(skill, toolIds);
    for (const e of toolErrors) {
      result.valid = false;
      result.errors.push(`${file}: ${e}`);
    }

    result.skillApprovals.push({ file, data: skill });
  }

  // Plugin approvals
  result.pluginApprovals = validateSimpleApprovals(
    pluginApprovals,
    {
      validate: validatePluginApproval,
      getId: (d: PluginApprovalData) => d.pluginId,
      idLabel: "pluginId",
    },
    toolIds,
    result,
  );

  // Agent approvals
  result.agentApprovals = validateSimpleApprovals(
    agentApprovals,
    {
      validate: validateAgentApproval,
      getId: (d: AgentApprovalData) => d.agentId,
      idLabel: "agentId",
    },
    toolIds,
    result,
  );

  // Sandbox extension approvals. checkToolIds checks their installConfigs
  // like any other type's. The id of a git approval names a repository rather
  // than one artifact, so the dedupe means "one approval per repository per
  // vendor".
  result.sandboxExtensionApprovals = validateSimpleApprovals(
    sandboxExtensionApprovals,
    {
      validate: validateSandboxExtensionApproval,
      getId: (d: SandboxExtensionApprovalData) => d.sandboxExtensionId,
      idLabel: "sandboxExtensionId",
    },
    toolIds,
    result,
  );

  // Marketplace approvals — no id/installConfigs, so this doesn't fit
  // validateSimpleApprovals' shape (which dedupes by id and checks tool
  // references); a bespoke loop mirrors what skill approvals already do for
  // the same reason.
  for (const { file, data } of marketplaceApprovals) {
    const marketplaceResult = validateMarketplaceApproval(data);
    if (!marketplaceResult.valid) {
      result.valid = false;
      result.errors.push(`${file}: ${marketplaceResult.errors.join(", ")}`);
      continue;
    }
    result.marketplaceApprovals.push({
      file,
      data: data as MarketplaceApprovalData,
    });
  }

  return result;
}

// --- File reading layer ---

/**
 * Read and validate all files in a vendor repo directory.
 * Thin wrapper around validateVendorData that handles I/O.
 */
// Reads and JSON-parses every *.json file in `${repoDir}/${dirName}`, in
// file name order (code point order, so `io.example--pdf.json` comes before
// `io.example.json`). The order is part of the conflict rule in README.md
// § Conflicting approvals: when two of one organization's approvals produce
// the same ID, it decides which one is published, so it must not depend on
// the order the filesystem lists them in.
// Returns { entries: [] } if the directory doesn't exist. On a JSON-parse
// failure, returns { error } immediately (matching the existing
// early-return-on-first-bad-file behavior each caller had inline).
export function readApprovalDir<T>(
  repoDir: string,
  dirName: string,
): { entries: { file: string; data: T }[] } | { error: string } {
  const dir = resolve(repoDir, dirName);
  if (!existsSync(dir)) return { entries: [] };

  const entries: { file: string; data: T }[] = [];
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()) {
    let data: unknown;
    try {
      data = JSON.parse(readFileSync(join(dir, file), "utf-8"));
    } catch (err) {
      const detail = err instanceof Error ? err.message : "";
      return {
        error: `${dirName}/${file} is not valid JSON${detail ? `: ${detail}` : ""}`,
      };
    }
    entries.push({ file, data: data as T });
  }
  return { entries };
}

export function validateVendorFiles(
  repoDir: string,
  expectedVendorId?: string,
): VendorValidationResult {
  const orgPath = resolve(repoDir, "organization.json");
  if (!existsSync(orgPath)) {
    return emptyResult(["organization.json not found"]);
  }

  let orgRaw: unknown;
  try {
    orgRaw = JSON.parse(readFileSync(orgPath, "utf-8"));
  } catch (err) {
    const detail = err instanceof Error ? err.message : "";
    return emptyResult([
      `organization.json is not valid JSON${detail ? `: ${detail}` : ""}`,
    ]);
  }

  const mcpResult = readApprovalDir<ApprovalData>(repoDir, "mcp");
  if ("error" in mcpResult) return emptyResult([mcpResult.error]);

  const skillsResult = readApprovalDir<SkillApprovalData>(repoDir, "skills");
  if ("error" in skillsResult) return emptyResult([skillsResult.error]);

  const pluginsResult = readApprovalDir<PluginApprovalData>(repoDir, "plugins");
  if ("error" in pluginsResult) return emptyResult([pluginsResult.error]);

  const agentsResult = readApprovalDir<AgentApprovalData>(repoDir, "agents");
  if ("error" in agentsResult) return emptyResult([agentsResult.error]);

  const marketplacesResult = readApprovalDir<MarketplaceApprovalData>(
    repoDir,
    "marketplaces",
  );
  if ("error" in marketplacesResult)
    return emptyResult([marketplacesResult.error]);

  const sandboxResult = readApprovalDir<SandboxExtensionApprovalData>(
    repoDir,
    "sandbox-extensions",
  );
  if ("error" in sandboxResult) return emptyResult([sandboxResult.error]);

  return validateVendorData(orgRaw, mcpResult.entries, {
    expectedVendorId,
    skillApprovals: skillsResult.entries,
    pluginApprovals: pluginsResult.entries,
    agentApprovals: agentsResult.entries,
    marketplaceApprovals: marketplacesResult.entries,
    sandboxExtensionApprovals: sandboxResult.entries,
  });
}

// --- Vendor ID lookup ---

interface VendorEntry {
  id: string;
  repo: string;
}

function lookupVendorId(repoDir: string): string | undefined {
  const vendorsPath = resolve(__dirname, "../vendors.json");
  if (!existsSync(vendorsPath)) return undefined;

  let remoteUrl: string;
  try {
    remoteUrl = execSync("git remote get-url origin", {
      cwd: repoDir,
      stdio: "pipe",
    })
      .toString()
      .trim();
  } catch {
    return undefined;
  }

  const vendors = JSON.parse(
    readFileSync(vendorsPath, "utf-8"),
  ) as VendorEntry[];

  const normalize = (url: string) =>
    url
      .replace(/\.git$/, "")
      .replace(/^git@github\.com:/, "https://github.com/");
  const entry = vendors.find((v) => normalize(v.repo) === normalize(remoteUrl));
  return entry?.id;
}

function loadVendorIds(): Set<string> | undefined {
  const vendorsPath = resolve(__dirname, "../vendors.json");
  if (!existsSync(vendorsPath)) return undefined;

  const vendors = JSON.parse(
    readFileSync(vendorsPath, "utf-8"),
  ) as VendorEntry[];
  return new Set(vendors.map((v) => v.id));
}

// --- CLI entry point ---

export async function validateVendorRepo(repoDir: string): Promise<boolean> {
  console.log("=== AI Registry — Vendor Validation ===\n");

  const expectedVendorId = lookupVendorId(repoDir);
  if (expectedVendorId) {
    console.log(`Vendor ID from vendors.json: ${expectedVendorId}\n`);
  }

  console.log("Phase 1: Schema validation");
  const result = validateVendorFiles(repoDir, expectedVendorId);

  for (const e of result.errors) {
    console.error(`  FAIL: ${e}`);
  }
  for (const w of result.warnings) {
    console.warn(`  WARNING: ${w}`);
  }
  for (const { file } of result.approvals) {
    console.log(`  PASS: ${file}`);
  }

  const vendorIds = loadVendorIds();
  let trustValid = true;
  if (vendorIds) {
    const org = result.organization?.raw as
      | { trusts?: { org: string }[] }
      | undefined;
    const trustErrors = checkTrustedOrgIds(org?.trusts, vendorIds);
    for (const e of trustErrors) {
      console.error(`  FAIL: organization.json: ${e}`);
    }
    trustValid = trustErrors.length === 0;
  } else {
    console.warn(
      "  WARNING: could not verify trusted organizations — vendors.json not found",
    );
  }

  if (result.approvals.length > 0) {
    console.log("\nPhase 2: Anthropic MCP registry verification");
    for (const { file, data } of result.approvals) {
      try {
        const lookup = await lookupServer(data.serverId);
        const statusWarning = registryStatusWarning(lookup?.registry);
        if (!lookup) {
          console.warn(
            `  WARNING: ${file} — serverId "${data.serverId}" not found in Anthropic MCP registry (may be newly submitted)`,
          );
        } else if (statusWarning) {
          console.warn(
            `  WARNING: ${file} — serverId "${data.serverId}" ${statusWarning}`,
          );
        } else {
          console.log(`  PASS: ${file}`);
          console.log(`    Name: ${lookup.name}`);
          console.log(`    Description: ${lookup.description}`);
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(
          `  WARNING: ${file} — could not reach Anthropic MCP registry: ${message}`,
        );
      }
    }
  }

  if (result.skillApprovals.length > 0) {
    console.log("\nPhase 3: Skill source verification");
    const { fetchSkillMetadata } = await import("./skill-source.js");
    const tmpDir = join(repoDir, ".tmp-validate-skills");
    mkdirSync(tmpDir, { recursive: true });

    try {
      for (const { file, data } of result.skillApprovals) {
        const { path } = data.source;

        // Resolve paths, expanding any globs to concrete paths
        let pathsToVerify: (string | undefined)[];
        if (path === undefined) {
          pathsToVerify = [undefined];
        } else {
          // A glob clones the source to expand, so an unreachable repo or a
          // ref that doesn't exist throws here. Skip the approval: its raw
          // paths are nothing to verify, and one bad approval must not end
          // the run.
          try {
            const { resolved, warnings } = resolveSkillPaths(
              data.source.url,
              path,
              tmpDir,
              data.source.ref,
            );
            for (const w of warnings) {
              console.warn(`  WARNING: ${file} — ${w}`);
            }
            pathsToVerify = resolved;
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            console.warn(
              `  WARNING: ${file} — could not resolve skill paths: ${message}`,
            );
            continue;
          }
        }

        for (const singlePath of pathsToVerify) {
          try {
            const metadata = fetchSkillMetadata(
              data.source.url,
              singlePath,
              tmpDir,
              data.source.ref,
            );
            const label = singlePath ? `${file} (${singlePath})` : file;
            console.log(`  PASS: ${label}`);
            console.log(`    Name: ${metadata.name}`);
            console.log(`    Description: ${metadata.description}`);
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            const label = singlePath ? `${file} (${singlePath})` : file;
            console.warn(
              `  WARNING: ${label} — could not verify skill source: ${message}`,
            );
          }
        }
      }
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  if (result.pluginApprovals.length > 0) {
    console.log("\nPhase 4: Plugin manifest verification");
    const { fetchPluginManifest } = await import("./plugin-source.js");
    const tmpDir = join(repoDir, ".tmp-validate-plugins");
    mkdirSync(tmpDir, { recursive: true });

    try {
      for (const { file, data } of result.pluginApprovals) {
        try {
          const metadata = fetchPluginManifest(
            data.source.url,
            data.source.path,
            tmpDir,
            data.source.ref,
          );
          console.log(`  PASS: ${file}`);
          console.log(`    Name: ${metadata.name}`);
          console.log(`    Description: ${metadata.description}`);
          console.log(
            `    Contains: ${metadata.containedSkills.length} skill(s), ${metadata.containedMcpServers.length} MCP server(s)`,
          );
          // Warnings, never failures: a Plugin that isn't an Agent Plugin
          // is still a Plugin. The messages are the ones consolidation
          // publishes in agentPluginIssues.
          for (const issue of metadata.agentPluginIssues) {
            console.warn(`  WARNING: ${file} — not an Agent Plugin: ${issue}`);
          }
          for (const notice of metadata.agentPluginNotices) {
            console.warn(`  WARNING: ${file} — ${notice}`);
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.warn(
            `  WARNING: ${file} — could not verify plugin source: ${message}`,
          );
        }
      }
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  if (result.agentApprovals.length > 0) {
    console.log("\nPhase 5: Agent card verification");
    for (const { file, data } of result.agentApprovals) {
      try {
        const metadata = await fetchAgentCard(data.source.url);
        console.log(`  PASS: ${file}`);
        console.log(`    Name: ${metadata.name}`);
        console.log(`    Description: ${metadata.description}`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(
          `  WARNING: ${file} — could not verify agent card: ${message}`,
        );
      }
    }
  }

  if (result.marketplaceApprovals.length > 0) {
    console.log("\nPhase 6: Marketplace expansion verification");
    const { fetchMarketplaceEntries, derivePluginIdFromSource } =
      await import("./marketplace-source.js");
    const { fetchPluginManifest } = await import("./plugin-source.js");
    const tmpDir = join(repoDir, ".tmp-validate-marketplaces");
    mkdirSync(tmpDir, { recursive: true });

    try {
      for (const { file, data } of result.marketplaceApprovals) {
        try {
          const { entries, warnings } = fetchMarketplaceEntries(
            data.source.url,
            data.source.format,
            data.source.path,
            tmpDir,
          );
          console.log(`  PASS: ${file} — ${entries.length} plugin(s) resolved`);
          for (const w of warnings) {
            console.warn(`  WARNING: ${file} — ${w}`);
          }

          for (const entry of entries) {
            const label = `${file} — ${entry.name} -> ${entry.resolved.url}${entry.resolved.path ? `/${entry.resolved.path}` : ""}`;
            try {
              const pluginId = derivePluginIdFromSource(entry.resolved);
              if (
                result.pluginApprovals.some((p) => p.data.pluginId === pluginId)
              ) {
                console.warn(
                  `    WARNING: ${label} (${pluginId}) — this organization already directly approves this pluginId; consolidation will skip this marketplace-derived duplicate`,
                );
                continue;
              }
              const metadata = fetchPluginManifest(
                entry.resolved.url,
                entry.resolved.path,
                tmpDir,
                entry.resolved.ref,
              );
              console.log(`    PASS: ${label} (${pluginId})`);
              console.log(`      Name: ${metadata.name}`);
              console.log(`      Description: ${metadata.description}`);
              for (const issue of metadata.agentPluginIssues) {
                console.warn(
                  `    WARNING: ${label} — not an Agent Plugin: ${issue}`,
                );
              }
              for (const notice of metadata.agentPluginNotices) {
                console.warn(`    WARNING: ${label} — ${notice}`);
              }
            } catch (err) {
              const message = err instanceof Error ? err.message : String(err);
              console.warn(
                `    WARNING: ${label} — could not verify plugin source: ${message}`,
              );
            }
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          console.warn(
            `  WARNING: ${file} — could not resolve marketplace: ${message}`,
          );
        }
      }
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  }

  if (result.sandboxExtensionApprovals.length > 0) {
    console.log("\nPhase 7: Sandbox extension source verification");
    const { enrichSandboxExtensions } = await import("./sandbox-source.js");
    const { enrichDockerKits } = await import("./docker-kit-source.js");

    // Reuses the consolidation path rather than a bespoke verification loop:
    // what a vendor wants to check before merging is exactly which entries
    // their approval will publish, and that is what expansion decides. Its own
    // warnings (unreachable source, bad spec, stray spec files, an image
    // without a kit descriptor) print as they happen.
    //
    // One call per format for the whole phase, not one per approval: the clone
    // cache is keyed on url+ref and lives for the length of a call, so two
    // approvals naming the same repository share a checkout only if they are
    // expanded together — which is also how phases 3, 4 and 6 share their
    // tmpDir. Images likewise share one Docker Hub token.
    const { pendingSandboxApproval } = await import("./consolidate.js");
    let resolved: SandboxEntry[] = [];
    try {
      const pending = result.sandboxExtensionApprovals.map(({ data }) =>
        pendingSandboxApproval(data),
      );
      const { sandboxTools, sandboxFeatures } = enrichSandboxExtensions(
        pending.filter((p) => p.format === undefined),
      );
      const { workloads, mixins } = await enrichDockerKits(
        pending.filter((p) => p.format === "docker-kit-v3"),
      );
      resolved = [...sandboxTools, ...sandboxFeatures, ...workloads, ...mixins];
    } catch (err) {
      // Anything expansion doesn't already handle itself — an unwritable temp
      // directory, a missing git — must not take down validation of every
      // other approval type in the repo. Phases 2-7 warn, they don't block.
      const message = err instanceof Error ? err.message : String(err);
      console.warn(
        `  WARNING: could not verify sandbox extension sources: ${message}`,
      );
    }

    for (const { file, data } of result.sandboxExtensionApprovals) {
      // Expansion prefixes every id it publishes with the approval's own id,
      // which is what attributes an entry back to the file that approved it.
      // An image approval publishes its one kit under the id itself.
      const found = resolved.filter(
        (e) =>
          e.sandboxExtensionId === data.sandboxExtensionId ||
          e.sandboxExtensionId.startsWith(`${data.sandboxExtensionId}/`),
      );
      if (found.length === 0) {
        const from =
          data.format === undefined
            ? data.source.url
            : `${data.source.image}:${data.source.tag}`;
        console.warn(
          `  WARNING: ${file} — no sandbox extensions could be resolved from ${from}`,
        );
        continue;
      }
      console.log(`  PASS: ${file} — ${found.length} extension(s) resolved`);
      for (const entry of found) {
        console.log(`    ${entry.sandboxExtensionId} (${publishedAs(entry)})`);
        console.log(`      Name: ${entry.name}`);
        console.log(`      Description: ${entry.description}`);
        if (entry.format !== undefined) {
          console.log(`      Digest: ${entry.source.digest}`);
        }
      }
    }
  }

  console.log("\n--- Summary ---");
  if (!result.valid || !trustValid) {
    console.error("FAILED: Validation errors found");
    return false;
  }
  if (result.warnings.length > 0) {
    console.warn("PASSED with warnings");
  } else {
    console.log("PASSED: All files valid");
  }
  return true;
}

// How Phase 7 names what an entry was resolved as.
function publishedAs(entry: SandboxEntry): string {
  if (entry.format === "docker-kit-v3") {
    return `Docker Sandbox Kit ${entry.kind}`;
  }
  return `enclave ${entry.kind === "sandbox" ? "tools" : "features"}`;
}
