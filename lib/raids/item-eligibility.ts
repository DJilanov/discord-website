import type { CatalogItem } from "./contracts";

export function itemMatchesFaction(
  item: CatalogItem,
  faction: string,
): boolean {
  return !item.faction || item.faction === faction;
}

export function canReserveItem(
  item: CatalogItem,
  character: { className: CatalogItem["classes"][number]; faction: string },
): boolean {
  return (
    item.classes.includes(character.className) &&
    itemMatchesFaction(item, character.faction)
  );
}
