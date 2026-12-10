import tbc from "@/content/raid-items/tbc.json";
import forever from "@/content/raid-items/forever.json";
import { itemDetailsBundleSchema } from "./item-detail-contracts";
import type { CatalogItem } from "./contracts";
import type { RaidGame } from "./games";

const tbcDetails = itemDetailsBundleSchema.parse(tbc);
const foreverDetails = itemDetailsBundleSchema.parse(forever);
if (tbcDetails.game !== "tbc" || foreverDetails.game !== "forever")
  throw new Error("Raid item details must match their game edition.");
export function enrichCatalogItems(
  game: RaidGame,
  items: CatalogItem[],
): CatalogItem[] {
  return items.map((item) => {
    const details =
      (game === "tbc" ? tbcDetails : foreverDetails).items[String(item.itemId)];
    return details?.name === item.name ? { ...item, details } : item;
  });
}
