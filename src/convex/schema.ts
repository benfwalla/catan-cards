import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  rooms: defineTable({
    code: v.string(),
    createdAt: v.number(),
    devCardDeck: v.array(v.string()), // shuffled deck of remaining dev cards
  }).index("by_code", ["code"]),

  players: defineTable({
    roomId: v.id("rooms"),
    name: v.string(),
    color: v.string(),
    // resource counts
    brick: v.number(),
    lumber: v.number(),
    ore: v.number(),
    grain: v.number(),
    wool: v.number(),
    // dev cards in hand (not yet played)
    devCards: v.array(v.string()),
    // dev cards played (visible)
    playedDevCards: v.array(v.string()),
    joinedAt: v.number(),
    longestRoad: v.optional(v.boolean()),
    largestArmy: v.optional(v.boolean()),
  }).index("by_room", ["roomId"]),
  cardPlays: defineTable({
    roomId: v.id("rooms"),
    playerId: v.id("players"),
    playerName: v.string(),
    card: v.string(),
    seenBy: v.array(v.id("players")),
    createdAt: v.number(),
  }).index("by_room", ["roomId", "createdAt"]),

  steals: defineTable({
    roomId: v.id("rooms"),
    thiefId: v.id("players"),
    thiefName: v.string(),
    victimId: v.id("players"),
    resource: v.string(),
    seenByVictim: v.boolean(),
    createdAt: v.number(),
  }).index("by_victim", ["victimId", "seenByVictim"]),
});
