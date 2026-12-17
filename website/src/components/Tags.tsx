// A plugin's keywords as chips. They come straight from the manifest, so
// they're deduplicated here: a repeated keyword would otherwise collide on
// key. With a limit, the rest are counted instead of shown.
export function Tags({
  tags,
  limit,
  className = "",
}: {
  tags: string[] | undefined;
  limit?: number;
  className?: string;
}) {
  const unique = [...new Set(tags ?? [])];
  if (unique.length === 0) return null;
  const shown = limit === undefined ? unique : unique.slice(0, limit);
  const hidden = unique.length - shown.length;
  const chip =
    "text-xs px-2 py-0.5 rounded-full border border-border bg-muted/30 text-muted-foreground";
  return (
    <div className={`flex gap-2 flex-wrap ${className}`}>
      {shown.map((tag) => (
        <span key={tag} className={chip}>
          {tag}
        </span>
      ))}
      {hidden > 0 && (
        <span className={chip} title={unique.slice(shown.length).join(", ")}>
          +{hidden}
        </span>
      )}
    </div>
  );
}
