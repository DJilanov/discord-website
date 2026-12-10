import type { CatalogView } from "@/lib/raids/contracts";

export function CatalogCoverage({
  catalog,
}: {
  catalog: CatalogView | null;
}): React.JSX.Element | null {
  if (catalog?.coverage !== "partial") return null;
  return (
    <p className="raid-notice" role="note">
      <strong>Known drops so far · {catalog.items.length} items.</strong> This
      loot list is incomplete. Some drops may not be listed yet.
    </p>
  );
}
