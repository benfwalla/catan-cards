import { query, mutation } from "./_generated/server";
import { v } from "convex/values";

// Standard Catan development card distribution
function createDevCardDeck(): string[] {
  const cards: string[] = [
    ...Array(14).fill("Knight"),
    ...Array(2).fill("Road Building"),
    ...Array(2).fill("Year of Plenty"),
    ...Array(2).fill("Monopoly"),
    ...Array(5).fill("Victory Point"),
  ];
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

const PLAYER_COLORS = ["#c62828", "#1565c0", "#e65100", "#2e7d32"];
const RESOURCE_KEYS = ["brick", "lumber", "ore", "grain", "wool"] as const;

export const createRoom = mutation({
  args: { playerName: v.string() },
  handler: async (ctx, args) => {
    const code = Math.random().toString(36).substring(2, 8).toUpperCase();
    const roomId = await ctx.db.insert("rooms", {
      code,
      createdAt: Date.now(),
      devCardDeck: createDevCardDeck(),
    });
    const playerId = await ctx.db.insert("players", {
      roomId,
      name: args.playerName,
      color: PLAYER_COLORS[0],
      brick: 0, lumber: 0, ore: 0, grain: 0, wool: 0,
      devCards: [],
      playedDevCards: [],
      joinedAt: Date.now(),
    });
    return { roomId, code, playerId };
  },
});

export const joinRoom = mutation({
  args: { code: v.string(), playerName: v.string() },
  handler: async (ctx, args) => {
    const room = await ctx.db
      .query("rooms")
      .withIndex("by_code", (q) => q.eq("code", args.code.toUpperCase()))
      .unique();
    if (!room) throw new Error("Room not found");

    const players = await ctx.db
      .query("players")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .collect();

    const existing = players.find(
      (p) => p.name.toLowerCase() === args.playerName.toLowerCase()
    );
    if (existing) {
      return { roomId: room._id, playerId: existing._id };
    }

    if (players.length >= 4) throw new Error("Room is full");

    const playerId = await ctx.db.insert("players", {
      roomId: room._id,
      name: args.playerName,
      color: PLAYER_COLORS[players.length],
      brick: 0, lumber: 0, ore: 0, grain: 0, wool: 0,
      devCards: [],
      playedDevCards: [],
      joinedAt: Date.now(),
    });
    return { roomId: room._id, playerId };
  },
});

export const getRoomByCode = query({
  args: { code: v.string() },
  handler: async (ctx, args) => {
    const room = await ctx.db
      .query("rooms")
      .withIndex("by_code", (q) => q.eq("code", args.code.toUpperCase()))
      .unique();
    if (!room) return null;
    const players = await ctx.db
      .query("players")
      .withIndex("by_room", (q) => q.eq("roomId", room._id))
      .order("asc")
      .collect();
    return { room, players, deckRemaining: room.devCardDeck.length };
  },
});

export const getRoom = query({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args) => {
    const room = await ctx.db.get(args.roomId);
    if (!room) return null;
    const players = await ctx.db
      .query("players")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .order("asc")
      .collect();
    return { room, players, deckRemaining: room.devCardDeck.length };
  },
});

export const updateResource = mutation({
  args: {
    playerId: v.id("players"),
    resource: v.union(
      v.literal("brick"), v.literal("lumber"), v.literal("ore"),
      v.literal("grain"), v.literal("wool")
    ),
    delta: v.number(),
  },
  handler: async (ctx, args) => {
    const player = await ctx.db.get(args.playerId);
    if (!player) throw new Error("Player not found");
    const newVal = Math.max(0, (player[args.resource] as number) + args.delta);
    await ctx.db.patch(args.playerId, { [args.resource]: newVal });
  },
});

export const buyDevCard = mutation({
  args: { playerId: v.id("players") },
  handler: async (ctx, args) => {
    const player = await ctx.db.get(args.playerId);
    if (!player) throw new Error("Player not found");
    if (player.ore < 1 || player.wool < 1 || player.grain < 1) {
      throw new Error("Not enough resources (need 1 ore, 1 wool, 1 grain)");
    }
    const room = await ctx.db.get(player.roomId);
    if (!room || room.devCardDeck.length === 0) {
      throw new Error("No development cards remaining");
    }
    const deck = [...room.devCardDeck];
    const card = deck.pop()!;
    await ctx.db.patch(room._id, { devCardDeck: deck });
    await ctx.db.patch(args.playerId, {
      ore: player.ore - 1,
      wool: player.wool - 1,
      grain: player.grain - 1,
      devCards: [...player.devCards, card],
    });
    return card;
  },
});

export const playDevCard = mutation({
  args: { playerId: v.id("players"), cardIndex: v.number() },
  handler: async (ctx, args) => {
    const player = await ctx.db.get(args.playerId);
    if (!player) throw new Error("Player not found");
    if (args.cardIndex < 0 || args.cardIndex >= player.devCards.length) {
      throw new Error("Invalid card index");
    }
    const card = player.devCards[args.cardIndex];
    const newHand = [...player.devCards];
    newHand.splice(args.cardIndex, 1);
    await ctx.db.patch(args.playerId, {
      devCards: newHand,
      playedDevCards: [...player.playedDevCards, card],
    });

    // Notify other players
    await ctx.db.insert("cardPlays", {
      roomId: player.roomId,
      playerId: args.playerId,
      playerName: player.name,
      card,
      seenBy: [args.playerId], // player who played it has already "seen" it
      createdAt: Date.now(),
    });

    return card;
  },
});

export const stealResource = mutation({
  args: {
    thiefId: v.id("players"),
    victimId: v.id("players"),
  },
  handler: async (ctx, args) => {
    const victim = await ctx.db.get(args.victimId);
    if (!victim) throw new Error("Player not found");

    // Build pool of resources the victim has
    const pool: typeof RESOURCE_KEYS[number][] = [];
    for (const key of RESOURCE_KEYS) {
      for (let i = 0; i < victim[key]; i++) {
        pool.push(key);
      }
    }
    if (pool.length === 0) throw new Error("That player has no resources to steal!");

    // Pick random
    const stolen = pool[Math.floor(Math.random() * pool.length)];

    // Decrement victim
    await ctx.db.patch(args.victimId, { [stolen]: victim[stolen] - 1 });

    // Increment thief
    const thief = await ctx.db.get(args.thiefId);
    if (!thief) throw new Error("Player not found");
    await ctx.db.patch(args.thiefId, { [stolen]: (thief[stolen] as number) + 1 });

    // Log the steal for victim notification
    await ctx.db.insert("steals", {
      roomId: victim.roomId,
      thiefId: args.thiefId,
      thiefName: thief.name,
      victimId: args.victimId,
      resource: stolen,
      seenByVictim: false,
      createdAt: Date.now(),
    });

    return stolen;
  },
});

export const getUnseenCardPlay = query({
  args: { playerId: v.id("players"), roomId: v.id("rooms") },
  handler: async (ctx, args) => {
    const recent = await ctx.db
      .query("cardPlays")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .order("desc")
      .take(10);
    // Find first one not seen by this player
    return recent.find((cp) => !cp.seenBy.includes(args.playerId)) ?? null;
  },
});

export const dismissCardPlay = mutation({
  args: { cardPlayId: v.id("cardPlays"), playerId: v.id("players") },
  handler: async (ctx, args) => {
    const cp = await ctx.db.get(args.cardPlayId);
    if (!cp) return;
    await ctx.db.patch(args.cardPlayId, { seenBy: [...cp.seenBy, args.playerId] });
  },
});

export const getUnseenSteal = query({
  args: { playerId: v.id("players") },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("steals")
      .withIndex("by_victim", (q) => q.eq("victimId", args.playerId).eq("seenByVictim", false))
      .first();
  },
});

export const dismissSteal = mutation({
  args: { stealId: v.id("steals") },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.stealId, { seenByVictim: true });
  },
});

export const buildItem = mutation({
  args: {
    playerId: v.id("players"),
    item: v.union(v.literal("road"), v.literal("settlement"), v.literal("city"), v.literal("devCard")),
  },
  handler: async (ctx, args) => {
    const player = await ctx.db.get(args.playerId);
    if (!player) throw new Error("Player not found");

    const costs: Record<string, Record<string, number>> = {
      road: { brick: 1, lumber: 1 },
      settlement: { brick: 1, lumber: 1, grain: 1, wool: 1 },
      city: { ore: 3, grain: 2 },
      devCard: { ore: 1, grain: 1, wool: 1 },
    };
    const cost = costs[args.item];
    for (const [res, amount] of Object.entries(cost)) {
      if ((player[res as keyof typeof player] as number) < amount) {
        throw new Error(`Not enough ${res}`);
      }
    }

    const patch: Record<string, number> = {};
    for (const [res, amount] of Object.entries(cost)) {
      patch[res] = (player[res as keyof typeof player] as number) - amount;
    }

    // If dev card, draw from deck
    if (args.item === "devCard") {
      const room = await ctx.db.get(player.roomId);
      if (!room || room.devCardDeck.length === 0) throw new Error("No dev cards left");
      const deck = [...room.devCardDeck];
      const card = deck.pop()!;
      await ctx.db.patch(room._id, { devCardDeck: deck });
      await ctx.db.patch(args.playerId, { ...patch, devCards: [...player.devCards, card] });
      return card;
    }

    await ctx.db.patch(args.playerId, patch);
    return args.item;
  },
});

export const bankTrade = mutation({
  args: {
    playerId: v.id("players"),
    give: v.union(v.literal("brick"), v.literal("lumber"), v.literal("ore"), v.literal("grain"), v.literal("wool")),
    receive: v.union(v.literal("brick"), v.literal("lumber"), v.literal("ore"), v.literal("grain"), v.literal("wool")),
    ratio: v.union(v.literal(2), v.literal(3), v.literal(4)),
  },
  handler: async (ctx, args) => {
    if (args.give === args.receive) throw new Error("Can't trade same resource");
    const player = await ctx.db.get(args.playerId);
    if (!player) throw new Error("Player not found");
    if ((player[args.give] as number) < args.ratio) throw new Error(`Need at least ${args.ratio} of that resource`);
    await ctx.db.patch(args.playerId, {
      [args.give]: (player[args.give] as number) - args.ratio,
      [args.receive]: (player[args.receive] as number) + 1,
    });
  },
});

export const claimSpecial = mutation({
  args: {
    playerId: v.id("players"),
    card: v.union(v.literal("longestRoad"), v.literal("largestArmy")),
  },
  handler: async (ctx, args) => {
    const player = await ctx.db.get(args.playerId);
    if (!player) throw new Error("Player not found");
    // Remove from all players in room first
    const players = await ctx.db
      .query("players")
      .withIndex("by_room", (q) => q.eq("roomId", player.roomId))
      .collect();
    for (const p of players) {
      if (p[args.card]) {
        await ctx.db.patch(p._id, { [args.card]: false });
      }
    }
    // Give to this player
    await ctx.db.patch(args.playerId, { [args.card]: true });
  },
});

export const changeColor = mutation({
  args: { playerId: v.id("players"), color: v.string() },
  handler: async (ctx, args) => {
    const player = await ctx.db.get(args.playerId);
    if (!player) throw new Error("Player not found");
    await ctx.db.patch(args.playerId, { color: args.color });
  },
});

export const resetGame = mutation({
  args: { roomId: v.id("rooms") },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.roomId, { devCardDeck: createDevCardDeck() });
    const players = await ctx.db
      .query("players")
      .withIndex("by_room", (q) => q.eq("roomId", args.roomId))
      .collect();
    for (const p of players) {
      await ctx.db.patch(p._id, {
        brick: 0, lumber: 0, ore: 0, grain: 0, wool: 0,
        devCards: [], playedDevCards: [],
      });
    }
  },
});
