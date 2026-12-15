export const APM_REGISTRY_URL = "https://ai.open-vsx.org/";

export function apmMarketplaceUrl(orgId: string): string {
  return `${APM_REGISTRY_URL}api/v1/orgs/${encodeURIComponent(orgId)}/marketplace.json`;
}
