import { CircleAlert } from "lucide-react";

export interface TabButtonSpec<K extends string> {
  key: K;
  label: string;
  // Left out where a count means nothing, as for the install tools on a
  // plugin page.
  count?: number;
  // Marks a tab whose content says something can't be done, as for a tool
  // that can't install a plugin. The tab still opens, to say why.
  unavailable?: boolean;
}

/**
 * A row of tab buttons with their counts, wrapping rather than clipping.
 *
 * Shared by the home page browser (once per group, inside `BrowserTabsRow`),
 * the per-organization page and the per-tool page, so a row that outgrows its container behaves
 * the same on all three — adding an artifact type adds a tab to each, and
 * none has room to spare.
 *
 * `className` is where a caller turns wrapping off at a breakpoint where it
 * knows the row fits.
 */
export function TabButtons<K extends string>({
  tabs,
  active,
  onSelect,
  className = "",
}: {
  tabs: readonly TabButtonSpec<K>[];
  active: K;
  onSelect: (key: K) => void;
  className?: string;
}) {
  return (
    <div className={`flex items-end flex-wrap ${className}`}>
      {tabs.map((t) => (
        <button
          key={t.key}
          onClick={() => onSelect(t.key)}
          aria-current={active === t.key ? "page" : undefined}
          className={`h-11 px-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
            active === t.key
              ? "border-primary text-primary"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          {t.label}
          {t.count !== undefined && ` (${t.count})`}
          {t.unavailable && (
            <span title="Can't install this plugin">
              <CircleAlert
                className="inline h-3.5 w-3.5 ml-1 -mt-0.5 opacity-70"
                aria-label="Can't install this plugin"
              />
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
