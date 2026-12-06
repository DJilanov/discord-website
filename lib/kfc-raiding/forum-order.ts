export interface DatedForumCard {
  eventId: string;
  threadId: string;
  startsAt: Date;
  lastMessageId: string | null;
}

export function chronologicalForumCards(
  cards: readonly DatedForumCard[],
): DatedForumCard[] {
  return [...cards].sort(
    (left, right): number =>
      left.startsAt.getTime() - right.startsAt.getTime() ||
      left.eventId.localeCompare(right.eventId),
  );
}

export function forumOrderRepair(
  cards: readonly DatedForumCard[],
): DatedForumCard[] {
  const expected = chronologicalForumCards(cards);
  const current = [...cards].sort((left, right): number => {
    const a = BigInt(left.lastMessageId ?? left.threadId);
    const b = BigInt(right.lastMessageId ?? right.threadId);
    return a === b ? 0 : a > b ? -1 : 1;
  });
  // Posting can only move a card to the front. Promote the smallest required
  // prefix, in reverse order, leaving the already ordered suffix untouched.
  for (let count = 0; count <= expected.length; count++) {
    const prefix = new Set(
      expected.slice(0, count).map((card) => card.threadId),
    );
    const remaining = current.filter((card) => !prefix.has(card.threadId));
    if (
      remaining.every(
        (card, index) => card.threadId === expected[count + index]?.threadId,
      )
    )
      return expected.slice(0, count).reverse();
  }
  return [];
}
