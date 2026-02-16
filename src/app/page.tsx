"use client";
import { useState, useCallback, useEffect, useRef } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../convex/_generated/api";
import { Id } from "../convex/_generated/dataModel";

const DEV_CARD_INFO: Record<string, { desc: string; emoji: string }> = {
  "Knight": { emoji: "⚔️", desc: "Move the robber to any hex. Steal 1 random resource from a player adjacent to that hex. The player with the most Knights (min 3) gets Largest Army (2 VP)." },
  "Victory Point": { emoji: "🏆", desc: "Worth 1 Victory Point. Keep it hidden until you have enough points to win. Cannot be stolen." },
  "Road Building": { emoji: "🛤️", desc: "Place 2 roads for free, following normal placement rules." },
  "Year of Plenty": { emoji: "🎁", desc: "Take any 2 resource cards from the bank. They can be the same or different resources." },
  "Monopoly": { emoji: "💰", desc: "Name 1 resource type. ALL other players must give you ALL of that resource from their hand." },
};

const BUILD_ITEMS = [
  { key: "road" as const, name: "Road", emoji: "🛤️", cost: { brick: 1, lumber: 1 } as Record<string, number> },
  { key: "settlement" as const, name: "Settlement", emoji: "🏠", cost: { brick: 1, lumber: 1, grain: 1, wool: 1 } as Record<string, number> },
  { key: "city" as const, name: "City", emoji: "🏙️", cost: { ore: 3, grain: 2 } as Record<string, number> },
  { key: "devCard" as const, name: "Dev Card", emoji: "🃏", cost: { ore: 1, grain: 1, wool: 1 } as Record<string, number> },
];

const RESOURCES = [
  { key: "brick" as const, label: "Brick", emoji: "🧱", color: "#c62828" },
  { key: "lumber" as const, label: "Lumber", emoji: "🪵", color: "#33691e" },
  { key: "ore" as const, label: "Ore", emoji: "⛰️", color: "#546e7a" },
  { key: "grain" as const, label: "Grain", emoji: "🌾", color: "#f9a825" },
  { key: "wool" as const, label: "Wool", emoji: "🐑", color: "#8bc34a" },
];

const PLAYER_COLORS = [
  { name: "Red", value: "#c62828" },
  { name: "Blue", value: "#1565c0" },
  { name: "Green", value: "#2e7d32" },
  { name: "White", value: "#e0e0e0" },
  { name: "Orange", value: "#e65100" },
];

function FlashCount({ value }: { value: number }) {
  const [flashKey, setFlashKey] = useState(0);
  const prevRef = useRef(value);
  useEffect(() => {
    if (prevRef.current !== value) {
      prevRef.current = value;
      setFlashKey((k) => k + 1);
    }
  }, [value]);
  return <span key={flashKey} className={`resource-count ${flashKey > 0 ? "flash" : ""}`}>{value}</span>;
}

function cardClass(card: string) {
  return card.replace(/\s/g, "");
}

function getStoredPlayer(code: string): { playerId: string; playerName: string } | null {
  try {
    const raw = localStorage.getItem(`catan-${code}`);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function storePlayer(code: string, playerId: string, playerName: string) {
  try { localStorage.setItem(`catan-${code}`, JSON.stringify({ playerId, playerName })); } catch {}
}

export default function Home() {
  const [name, setName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [roomId, setRoomId] = useState<Id<"rooms"> | null>(null);
  const [playerId, setPlayerId] = useState<Id<"players"> | null>(null);
  const [error, setError] = useState("");
  const [rejoining, setRejoining] = useState(true);
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [selectedCard, setSelectedCard] = useState<{ card: string; index: number } | null>(null);
  const [showStealPicker, setShowStealPicker] = useState(false);
  const [stealTarget, setStealTarget] = useState<{ id: Id<"players">; name: string } | null>(null);
  const [stolenResult, setStolenResult] = useState<string | null>(null);
  const [stealLoading, setStealLoading] = useState(false);
  const [showActions, setShowActions] = useState(false);
  const [showBankTrade, setShowBankTrade] = useState(false);
  const [showBuild, setShowBuild] = useState(false);
  const [buildConfirm, setBuildConfirm] = useState<{ name: string; emoji: string; cost: Record<string, number> } | null>(null);
  const [bankGive, setBankGive] = useState<string | null>(null);
  const [bankReceive, setBankReceive] = useState<string | null>(null);
  const [bankRatio, setBankRatio] = useState<2 | 3 | 4>(4);

  const createRoom = useMutation(api.functions.createRoom);
  const joinRoom = useMutation(api.functions.joinRoom);
  const getRoomByCode = useQuery(api.functions.getRoomByCode,
    roomCode ? { code: roomCode } : "skip"
  );
  const changeColor = useMutation(api.functions.changeColor);
  const updateResource = useMutation(api.functions.updateResource);
  const buyDevCard = useMutation(api.functions.buyDevCard);
  const playDevCard = useMutation(api.functions.playDevCard);
  const buildItem = useMutation(api.functions.buildItem);
  const stealResource = useMutation(api.functions.stealResource);
  const claimSpecial = useMutation(api.functions.claimSpecial);
  const bankTrade = useMutation(api.functions.bankTrade);
  const resetGame = useMutation(api.functions.resetGame);

  const gameData = useQuery(api.functions.getRoom, roomId ? { roomId } : "skip");
  const unseenSteal = useQuery(api.functions.getUnseenSteal, playerId ? { playerId } : "skip");
  const dismissSteal = useMutation(api.functions.dismissSteal);
  const unseenCardPlay = useQuery(api.functions.getUnseenCardPlay, playerId && roomId ? { playerId, roomId } : "skip");
  const dismissCardPlay = useMutation(api.functions.dismissCardPlay);

  // On mount: check URL hash for room code
  useEffect(() => {
    const hash = window.location.hash.replace("#", "").toUpperCase();
    if (hash && hash.length >= 4) {
      setRoomCode(hash);
    } else {
      setRejoining(false);
    }
  }, []);

  // When we have room data from code lookup, try to rejoin
  useEffect(() => {
    if (!roomCode) return;
    if (getRoomByCode === undefined) return; // loading
    if (getRoomByCode === null) {
      setRejoining(false);
      setError("Room not found");
      return;
    }
    setRoomId(getRoomByCode.room._id);
    const stored = getStoredPlayer(roomCode);
    if (stored) {
      // Verify player is still in the room
      const found = getRoomByCode.players.find((p: any) => p._id === stored.playerId);
      if (found) {
        setPlayerId(stored.playerId as Id<"players">);
        setName(stored.playerName);
      }
    }
    setRejoining(false);
  }, [roomCode, getRoomByCode]);

  const handleCreate = useCallback(async () => {
    if (!name.trim()) return;
    setError("");
    try {
      const r = await createRoom({ playerName: name.trim() });
      setRoomId(r.roomId);
      setPlayerId(r.playerId);
      setRoomCode(r.code);
      window.location.hash = r.code;
      storePlayer(r.code, r.playerId, name.trim());
    } catch (e: any) { setError(e.message); }
  }, [name, createRoom]);

  const handleJoin = useCallback(async (codeOverride?: string) => {
    const code = (codeOverride || joinCode).trim().toUpperCase();
    if (!name.trim() || !code) return;
    setError("");
    try {
      const r = await joinRoom({ code, playerName: name.trim() });
      setRoomId(r.roomId);
      setPlayerId(r.playerId);
      setRoomCode(code);
      window.location.hash = code;
      storePlayer(code, r.playerId, name.trim());
    } catch (e: any) { setError(e.message); }
  }, [name, joinCode, joinRoom]);

  const handleBuy = useCallback(async () => {
    if (!playerId) return;
    setError("");
    try {
      await buyDevCard({ playerId });
    } catch (e: any) { setError(e.message); }
  }, [playerId, buyDevCard]);

  // Loading state for rejoin
  if (rejoining) {
    return (
      <div className="page">
        <div className="hex-pattern" />
        <h1 className="logo">⬡ CATAN CARDS</h1>
        <p className="subtitle">Reconnecting...</p>
      </div>
    );
  }

  // In a room but no player yet (came via URL, need to join)
  if (roomId && !playerId && getRoomByCode) {
    return (
      <div className="page">
        <div className="hex-pattern" />
        <h1 className="logo">⬡ CATAN CARDS</h1>
        <p className="subtitle">Room {roomCode} — {getRoomByCode.players.length}/4 players</p>
        <div className="lobby">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your name"
            maxLength={20}
            autoFocus
            onKeyDown={(e) => e.key === "Enter" && handleJoin(roomCode!)}
          />
          <button className="btn btn-primary" onClick={() => handleJoin(roomCode!)} disabled={!name.trim()}>
            Join Room
          </button>
          {error && <p className="error">{error}</p>}
        </div>
      </div>
    );
  }

  // Lobby
  if (!roomId || !playerId) {
    return (
      <div className="page">
        <div className="hex-pattern" />
        <h1 className="logo">⬡ CATAN CARDS</h1>
        <p className="subtitle">Resource & Development Card Tracker</p>
        <div className="lobby">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your name"
            maxLength={20}
            onKeyDown={(e) => e.key === "Enter" && handleCreate()}
          />
          <button className="btn btn-primary" onClick={handleCreate} disabled={!name.trim()}>
            Create Room
          </button>
          <div className="divider">— or join existing —</div>
          <div className="join-section">
            <input
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="Room code"
              maxLength={6}
              style={{ letterSpacing: "0.3em", textTransform: "uppercase" }}
              onKeyDown={(e) => e.key === "Enter" && handleJoin()}
            />
            <button className="btn btn-secondary" onClick={() => handleJoin()} disabled={!name.trim() || !joinCode.trim()}>
              Join Room
            </button>
          </div>
          {error && <p className="error">{error}</p>}
        </div>
      </div>
    );
  }

  // Game
  if (!gameData) {
    return (
      <div className="page">
        <div className="hex-pattern" />
        <h1 className="logo">⬡ CATAN CARDS</h1>
        <p className="subtitle">Loading...</p>
      </div>
    );
  }

  const { room, players, deckRemaining } = gameData;
  const me = players.find((p) => p._id === playerId);
  const shareUrl = typeof window !== "undefined" ? `${window.location.origin}#${room.code}` : "";

  return (
    <div className="page">
      <div className="hex-pattern" />
      <div className="game-header">
        <h1 className="logo" style={{ margin: 0, fontSize: "1.2rem" }}>⬡ CATAN</h1>
        <span className="room-code">{room.code}</span>
        <div style={{ marginLeft: "auto", position: "relative" }}>
          <button className="btn-reset" style={{ fontSize: "0.8rem", padding: "4px 10px" }} onClick={() => setShowActions(!showActions)}>
            ⚡ Actions
          </button>
          {showActions && (<>
            <div style={{ position: "fixed", inset: 0, zIndex: 19 }} onClick={() => setShowActions(false)} />
            <div style={{
              position: "absolute", top: "100%", right: 0, marginTop: 6, zIndex: 20,
              background: "var(--bg-card)", border: "1px solid var(--border)", borderRadius: 10,
              padding: 6, minWidth: 200, boxShadow: "0 8px 24px rgba(0,0,0,0.5)",
              display: "flex", flexDirection: "column",
            }}>
              {[
                { emoji: "🛤️", label: "Longest Road", active: me?.longestRoad, action: () => { claimSpecial({ playerId: playerId!, card: "longestRoad" }); setShowActions(false); }},
                { emoji: "⚔️", label: "Largest Army", active: me?.largestArmy, action: () => { claimSpecial({ playerId: playerId!, card: "largestArmy" }); setShowActions(false); }},
                null,
                { emoji: "🥷", label: "Steal Resource", action: () => { setShowStealPicker(true); setShowActions(false); setStolenResult(null); setStealTarget(null); }},
                { emoji: "🏦", label: "Bank Trade", action: () => { setShowBankTrade(true); setShowActions(false); setBankGive(null); setBankReceive(null); setBankRatio(4); }},
              ].map((item, i) => item === null ? (
                <div key={i} style={{ height: 1, background: "var(--border)", margin: "2px 0" }} />
              ) : (
                <button key={i} style={{
                  display: "flex", alignItems: "center", gap: 8, width: "100%", padding: "10px 12px",
                  background: item.active ? "rgba(212,160,54,0.15)" : "transparent",
                  border: "none", color: "var(--text)", borderRadius: 8, cursor: "pointer",
                  fontFamily: "'Cinzel', serif", fontSize: "0.8rem", textAlign: "left",
                  whiteSpace: "nowrap",
                }} onClick={item.action}>
                  <span style={{ width: 20, textAlign: "center", flexShrink: 0 }}>{item.emoji}</span>
                  {item.label}
                  {item.active && <span style={{ marginLeft: "auto", color: "var(--accent)" }}>✓</span>}
                </button>
              ))}
            </div>
          </>)}
        </div>
      </div>

      {error && <p className="error" style={{ marginBottom: 16 }}>{error}</p>}

      <div className="players-grid">
        {/* My card first */}
        {players.filter((p) => p._id === playerId).map((player) => {
          const isMe = true;
          return (
            <div key={player._id} className="player-card is-me">
              <div className="player-name" style={{ position: "relative" }}>
                <span
                  className="player-dot"
                  style={{ background: player.color, cursor: isMe ? "pointer" : "default" }}
                  onClick={() => isMe && setShowColorPicker(!showColorPicker)}
                />
                {player.name}
                {isMe && <span className="you-badge">You</span>}
                {player.longestRoad && <span style={{ fontSize: "0.7rem", color: "var(--accent)" }}>🛤️</span>}
                {player.largestArmy && <span style={{ fontSize: "0.7rem", color: "var(--accent)" }}>⚔️</span>}
                {isMe && showColorPicker && (
                  <div style={{
                    position: "absolute", top: "100%", left: 0, marginTop: 6,
                    display: "flex", gap: 6, background: "var(--bg)", border: "1px solid var(--border)",
                    borderRadius: 8, padding: "8px 10px", zIndex: 10,
                    boxShadow: "0 4px 16px rgba(0,0,0,0.4)",
                  }}>
                    {PLAYER_COLORS.map((c) => (
                      <button
                        key={c.value}
                        onClick={() => { changeColor({ playerId: player._id, color: c.value }); setShowColorPicker(false); }}
                        style={{
                          width: 26, height: 26, borderRadius: "50%",
                          background: c.value,
                          border: player.color === c.value ? "2px solid var(--accent)" : "2px solid transparent",
                          cursor: "pointer", outline: "none",
                        }}
                        title={c.name}
                      />
                    ))}
                  </div>
                )}
              </div>

              {isMe ? (
                <div className="resources">
                  {RESOURCES.map((r) => (
                    <div key={r.key} className="resource-row">
                      <div className="resource-icon" style={{ background: r.color + "22", color: r.color }}>
                        {r.emoji}
                      </div>
                      <span className="resource-name">{r.label}</span>
                      <FlashCount value={player[r.key]} />
                      <div className="resource-btns">
                        <button className="resource-btn" onClick={() => updateResource({ playerId: player._id, resource: r.key, delta: -1 })}>−</button>
                        <button className="resource-btn" onClick={() => updateResource({ playerId: player._id, resource: r.key, delta: 1 })}>+</button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="resources">
                  <div className="resource-row">
                    <span className="resource-name">Resource Cards</span>
                    <span className="resource-count">{player.brick + player.lumber + player.ore + player.grain + player.wool}</span>
                  </div>
                </div>
              )}

              <div className="dev-section">
                {player.devCards.length > 0 && (<>
                  <div className="dev-section-title">
                    Dev Cards in Hand {!isMe && `(${player.devCards.length})`}
                  </div>
                  <div className="dev-cards">
                    {isMe
                      ? player.devCards.map((card, i) => (
                          <button
                            key={i}
                            className={`dev-card ${cardClass(card)} playable`}
                            onClick={() => setSelectedCard({ card, index: i })}
                          >
                            {card}
                          </button>
                        ))
                      : Array(player.devCards.length).fill(0).map((_, i) => (
                          <span key={i} className="dev-card" style={{ background: "#3a2d18", color: "#6b5a3e" }}>?</span>
                        ))
                    }
                  </div>
                </>)}

                {player.playedDevCards.length > 0 && (
                  <>
                    <div className="dev-section-title" style={{ marginTop: 8 }}>Played</div>
                    <div className="dev-cards">
                      {player.playedDevCards.map((card, i) => (
                        <span key={i} className={`dev-card ${cardClass(card)}`} style={{ opacity: 0.7 }}>{card}</span>
                      ))}
                    </div>
                  </>
                )}

                {isMe && (
                  <button
                    className="buy-dev-btn"
                    onClick={() => setShowBuild(true)}
                  >
                    🔨 Build / Buy
                  </button>
                )}
              </div>
            </div>
          );
        })}
        {/* Other players - single row */}
        <div style={{ display: "flex", gap: 10, width: "100%", flexWrap: "wrap" }}>
          {players.filter((p) => p._id !== playerId).map((player) => (
            <div key={player._id} className="player-card" style={{
              flex: "1 1 calc(50% - 5px)", maxWidth: "calc(50% - 5px)", padding: "10px 12px",
            }}>
              <div className="player-name" style={{ fontSize: "0.95rem", marginBottom: 6 }}>
                <span className="player-dot" style={{ background: player.color, width: 10, height: 10 }} />
                {player.name}
                {player.longestRoad && <span style={{ fontSize: "0.65rem" }}>🛤️</span>}
                {player.largestArmy && <span style={{ fontSize: "0.65rem" }}>⚔️</span>}
              </div>
              <div style={{ display: "flex", gap: 16 }}>
                <div style={{ textAlign: "center" }}>
                  <FlashCount value={player.brick + player.lumber + player.ore + player.grain + player.wool} />
                  <div style={{ fontSize: "0.65rem", color: "var(--text-dim)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Resources</div>
                </div>
                <div style={{ textAlign: "center" }}>
                  <FlashCount value={player.devCards.length} />
                  <div style={{ fontSize: "0.65rem", color: "var(--text-dim)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Dev Cards</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {showBuild && me && !buildConfirm && (
        <div style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 100,
          display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
        }} onClick={() => setShowBuild(false)}>
          <div style={{
            background: "var(--bg-card)", border: "1.5px solid var(--accent)", borderRadius: 16,
            padding: 24, maxWidth: 340, width: "100%",
          }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ fontFamily: "'Cinzel', serif", fontSize: "1.1rem", color: "var(--accent)", marginBottom: 16, textAlign: "center" }}>
              🔨 Build / Buy
            </h3>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {BUILD_ITEMS.map((item) => {
                const canAfford = Object.entries(item.cost).every(
                  ([res, amt]) => (me[res as keyof typeof me] as number) >= amt
                );
                return (
                  <button key={item.key} disabled={!canAfford} onClick={() => setBuildConfirm({ name: item.name, emoji: item.emoji, cost: item.cost })} style={{
                    display: "flex", alignItems: "center", gap: 10, padding: "12px 14px",
                    background: "var(--bg)", border: "1.5px solid var(--border)", borderRadius: 10,
                    color: "var(--text)", cursor: canAfford ? "pointer" : "not-allowed",
                    opacity: canAfford ? 1 : 0.35, fontFamily: "'Crimson Pro', serif", fontSize: "1rem",
                    textAlign: "left", width: "100%",
                  }}>
                    <span style={{ fontSize: "1.3rem" }}>{item.emoji}</span>
                    <span style={{ fontFamily: "'Cinzel', serif", fontWeight: 700 }}>{item.name}</span>
                    <span style={{ marginLeft: "auto", fontSize: "0.85rem", color: "var(--text-dim)", whiteSpace: "nowrap" }}>
                      {Object.entries(item.cost).map(([r, a]) => `${a}${RESOURCES.find(res => res.key === r)?.emoji}`).join(" ")}
                    </span>
                  </button>
                );
              })}
            </div>
            <button className="btn btn-secondary" style={{ width: "100%", marginTop: 12 }} onClick={() => setShowBuild(false)}>Cancel</button>
          </div>
        </div>
      )}

      {buildConfirm && (
        <div style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 101,
          display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
        }} onClick={() => setBuildConfirm(null)}>
          <div style={{
            background: "var(--bg-card)", border: "1.5px solid var(--accent)", borderRadius: 16,
            padding: 24, maxWidth: 320, width: "100%", textAlign: "center",
          }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: "2.5rem", marginBottom: 8 }}>{buildConfirm.emoji}</div>
            <h3 style={{ fontFamily: "'Cinzel', serif", fontSize: "1.2rem", color: "var(--accent)", marginBottom: 12 }}>
              Build {buildConfirm.name}?
            </h3>
            <p style={{ fontSize: "0.9rem", color: "var(--text-dim)", marginBottom: 20 }}>
              Cost: {Object.entries(buildConfirm.cost).map(([r, a]) => `${a} ${RESOURCES.find(res => res.key === r)?.label}`).join(", ")}
            </p>
            <div style={{ display: "flex", gap: 10 }}>
              <button className="btn btn-secondary" style={{ flex: 1 }} onClick={() => setBuildConfirm(null)}>Cancel</button>
              <button className="btn btn-primary" style={{ flex: 1 }} onClick={async () => {
                try {
                  const itemKey = BUILD_ITEMS.find(b => b.name === buildConfirm.name)?.key;
                  if (itemKey) await buildItem({ playerId: playerId!, item: itemKey });
                  setBuildConfirm(null);
                  setShowBuild(false);
                } catch (e: any) { setError(e.message); setBuildConfirm(null); setShowBuild(false); }
              }}>Build!</button>
            </div>
          </div>
        </div>
      )}

      {showBankTrade && me && (
        <div style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 100,
          display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
        }} onClick={() => setShowBankTrade(false)}>
          <div style={{
            background: "var(--bg-card)", border: "1.5px solid var(--accent)", borderRadius: 16,
            padding: 24, maxWidth: 360, width: "100%",
          }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ fontFamily: "'Cinzel', serif", fontSize: "1.1rem", color: "var(--accent)", marginBottom: 12, textAlign: "center" }}>
              🏦 Bank Trade
            </h3>
            
            <p style={{ fontSize: "0.75rem", color: "var(--text-dim)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>Trade Ratio:</p>
            <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
              {([4, 3, 2] as const).map((r) => (
                <button key={r} onClick={() => { setBankRatio(r); setBankGive(null); }} style={{
                  flex: 1, padding: "8px", borderRadius: 8, fontFamily: "'Cinzel', serif", fontSize: "0.9rem", fontWeight: 700,
                  border: bankRatio === r ? "2px solid var(--accent)" : "1.5px solid var(--border)",
                  background: bankRatio === r ? "rgba(212,160,54,0.15)" : "var(--bg)",
                  color: bankRatio === r ? "var(--accent)" : "var(--text)", cursor: "pointer",
                  textAlign: "center",
                }}>
                  {r}:1
                  <div style={{ fontSize: "0.6rem", color: "var(--text-dim)", fontWeight: 400, letterSpacing: "0.02em" }}>
                    {r === 4 ? "Standard" : r === 3 ? "3:1 Port" : "2:1 Port"}
                  </div>
                </button>
              ))}
            </div>

            <p style={{ fontSize: "0.75rem", color: "var(--text-dim)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>Give {bankRatio}:</p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 6, marginBottom: 16 }}>
              {RESOURCES.map((r) => {
                const count = me[r.key] as number;
                const eligible = count >= bankRatio;
                const selected = bankGive === r.key;
                return (
                  <button key={r.key} disabled={!eligible} onClick={() => setBankGive(r.key)} style={{
                    padding: "8px 2px", borderRadius: 8, border: selected ? "2px solid var(--accent)" : "1.5px solid var(--border)",
                    background: selected ? "rgba(212,160,54,0.15)" : "var(--bg)", color: eligible ? "var(--text)" : "var(--text-dim)",
                    opacity: eligible ? 1 : 0.35, cursor: eligible ? "pointer" : "not-allowed", textAlign: "center",
                    fontFamily: "'Crimson Pro', serif", fontSize: "0.85rem",
                  }}>
                    <div style={{ fontSize: "1.2rem" }}>{r.emoji}</div>
                    <div>{count}</div>
                  </button>
                );
              })}
            </div>

            <p style={{ fontSize: "0.75rem", color: "var(--text-dim)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>Receive 1:</p>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 6, marginBottom: 20 }}>
              {RESOURCES.map((r) => {
                const selected = bankReceive === r.key;
                const isGiving = r.key === bankGive;
                return (
                  <button key={r.key} disabled={isGiving} onClick={() => setBankReceive(r.key)} style={{
                    padding: "8px 2px", borderRadius: 8, border: selected ? "2px solid var(--accent)" : "1.5px solid var(--border)",
                    background: selected ? "rgba(212,160,54,0.15)" : "var(--bg)", color: isGiving ? "var(--text-dim)" : "var(--text)",
                    opacity: isGiving ? 0.3 : 1, cursor: isGiving ? "not-allowed" : "pointer", textAlign: "center",
                    fontFamily: "'Crimson Pro', serif", fontSize: "0.85rem",
                  }}>
                    <div style={{ fontSize: "1.2rem" }}>{r.emoji}</div>
                    <div>{r.label}</div>
                  </button>
                );
              })}
            </div>

            <div style={{ display: "flex", gap: 10 }}>
              <button className="btn btn-secondary" style={{ flex: 1 }} onClick={() => setShowBankTrade(false)}>Cancel</button>
              <button className="btn btn-primary" style={{ flex: 1 }} disabled={!bankGive || !bankReceive} onClick={async () => {
                try {
                  await bankTrade({ playerId: playerId!, give: bankGive as any, receive: bankReceive as any, ratio: bankRatio });
                  setShowBankTrade(false);
                } catch (e: any) { setError(e.message); setShowBankTrade(false); }
              }}>Trade</button>
            </div>
          </div>
        </div>
      )}

      {unseenCardPlay && !stealTarget && !selectedCard && !showStealPicker && !showBankTrade && (
        <div style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 100,
          display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
        }} onClick={() => dismissCardPlay({ cardPlayId: unseenCardPlay._id, playerId: playerId! })}>
          <div style={{
            background: "var(--bg-card)", border: "1.5px solid var(--accent)", borderRadius: 16,
            padding: 24, maxWidth: 340, width: "100%", textAlign: "center",
          }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: "2.5rem", marginBottom: 8 }}>{DEV_CARD_INFO[unseenCardPlay.card]?.emoji || "🃏"}</div>
            <h3 style={{ fontFamily: "'Cinzel', serif", fontSize: "1.2rem", color: "var(--accent)", marginBottom: 8 }}>
              {unseenCardPlay.playerName} played
            </h3>
            <p style={{ fontSize: "1.3rem", fontFamily: "'Cinzel', serif", fontWeight: 700, marginBottom: 12 }}>
              {unseenCardPlay.card}
            </p>
            <p style={{ fontSize: "0.9rem", color: "var(--text-dim)", marginBottom: 20, lineHeight: 1.4 }}>
              {DEV_CARD_INFO[unseenCardPlay.card]?.desc}
            </p>
            <button className="btn btn-primary" style={{ width: "100%" }} onClick={() => dismissCardPlay({ cardPlayId: unseenCardPlay._id, playerId: playerId! })}>
              Got it
            </button>
          </div>
        </div>
      )}

      {unseenSteal && !stealTarget && !selectedCard && !unseenCardPlay && (
        <div style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 100,
          display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
        }} onClick={() => dismissSteal({ stealId: unseenSteal._id })}>
          <div style={{
            background: "var(--bg-card)", border: "1.5px solid var(--brick)", borderRadius: 16,
            padding: 24, maxWidth: 340, width: "100%", textAlign: "center",
          }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: "2.5rem", marginBottom: 8 }}>😤</div>
            <h3 style={{ fontFamily: "'Cinzel', serif", fontSize: "1.2rem", color: "var(--brick)", marginBottom: 12 }}>
              You were robbed!
            </h3>
            <p style={{ fontSize: "1rem", color: "var(--text)", marginBottom: 6 }}>
              <strong>{unseenSteal.thiefName}</strong> stole your
            </p>
            <p style={{ fontSize: "1.3rem", marginBottom: 20 }}>
              {RESOURCES.find(r => r.key === unseenSteal.resource)?.emoji} <strong>{RESOURCES.find(r => r.key === unseenSteal.resource)?.label}</strong>
            </p>
            <button className="btn btn-primary" style={{ width: "100%", background: "linear-gradient(135deg, var(--brick), #8b0000)" }} onClick={() => dismissSteal({ stealId: unseenSteal._id })}>
              I'll get that rat bastard back 😠
            </button>
          </div>
        </div>
      )}

      {showStealPicker && !stealTarget && (
        <div style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 100,
          display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
        }} onClick={() => setShowStealPicker(false)}>
          <div style={{
            background: "var(--bg-card)", border: "1.5px solid var(--accent)", borderRadius: 16,
            padding: 24, maxWidth: 340, width: "100%", textAlign: "center",
          }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: "2.5rem", marginBottom: 8 }}>🥷</div>
            <h3 style={{ fontFamily: "'Cinzel', serif", fontSize: "1.2rem", color: "var(--accent)", marginBottom: 16 }}>
              Steal from who?
            </h3>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {players.filter((p) => p._id !== playerId).map((p) => (
                <button key={p._id} style={{
                  display: "flex", alignItems: "center", gap: 10, padding: "12px 16px",
                  background: "var(--bg)", border: "1.5px solid var(--border)", borderRadius: 10,
                  color: "var(--text)", cursor: "pointer", fontFamily: "'Cinzel', serif", fontSize: "0.95rem",
                  opacity: (p.brick + p.lumber + p.ore + p.grain + p.wool) === 0 ? 0.35 : 1,
                }} disabled={(p.brick + p.lumber + p.ore + p.grain + p.wool) === 0}
                  onClick={() => { setStealTarget({ id: p._id, name: p.name }); setStolenResult(null); }}>
                  <span style={{ width: 12, height: 12, borderRadius: "50%", background: p.color, flexShrink: 0 }} />
                  {p.name}
                  <span style={{ marginLeft: "auto", color: "var(--text-dim)", fontSize: "0.8rem" }}>
                    {p.brick + p.lumber + p.ore + p.grain + p.wool} cards
                  </span>
                </button>
              ))}
            </div>
            <button className="btn btn-secondary" style={{ width: "100%", marginTop: 12 }} onClick={() => setShowStealPicker(false)}>Cancel</button>
          </div>
        </div>
      )}

      {stealTarget && (
        <div style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 100,
          display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
        }} onClick={() => { setStealTarget(null); setStolenResult(null); }}>
          <div style={{
            background: "var(--bg-card)", border: "1.5px solid var(--accent)", borderRadius: 16,
            padding: 24, maxWidth: 340, width: "100%", textAlign: "center",
          }} onClick={(e) => e.stopPropagation()}>
            {stolenResult ? (
              <>
                <div style={{ fontSize: "2.5rem", marginBottom: 8 }}>
                  {RESOURCES.find(r => r.key === stolenResult)?.emoji}
                </div>
                <h3 style={{ fontFamily: "'Cinzel', serif", fontSize: "1.2rem", color: "var(--accent)", marginBottom: 12 }}>
                  Stolen from {stealTarget.name}!
                </h3>
                <p style={{ fontSize: "1.1rem", color: "var(--text)", marginBottom: 20 }}>
                  You stole 1 <strong>{RESOURCES.find(r => r.key === stolenResult)?.label}</strong>
                </p>
                <button className="btn btn-primary" style={{ width: "100%" }} onClick={() => { setStealTarget(null); setStolenResult(null); setShowStealPicker(false); }}>
                  Nice 😈
                </button>
              </>
            ) : (
              <>
                <div style={{ fontSize: "2.5rem", marginBottom: 8 }}>🥷</div>
                <h3 style={{ fontFamily: "'Cinzel', serif", fontSize: "1.2rem", color: "var(--accent)", marginBottom: 12 }}>
                  Steal from {stealTarget.name}?
                </h3>
                <p style={{ fontSize: "0.9rem", color: "var(--text-dim)", marginBottom: 20 }}>
                  A random resource card will be taken from their hand and added to yours.
                </p>
                <div style={{ display: "flex", gap: 10 }}>
                  <button className="btn btn-secondary" style={{ flex: 1 }} onClick={() => { setStealTarget(null); setStolenResult(null); setShowStealPicker(false); }}>
                    Cancel
                  </button>
                  <button className="btn btn-primary" style={{ flex: 1 }} disabled={stealLoading} onClick={async () => {
                    if (stealLoading) return;
                    setStealLoading(true);
                    try {
                      const result = await stealResource({ thiefId: playerId!, victimId: stealTarget.id });
                      setStolenResult(result);
                    } catch (e: any) {
                      setError(e.message);
                      setStealTarget(null);
                    } finally {
                      setStealLoading(false);
                    }
                  }}>
                    {stealLoading ? "Stealing..." : "Steal! 🃏"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {selectedCard && (
        <div style={{
          position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", zIndex: 100,
          display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
        }} onClick={() => setSelectedCard(null)}>
          <div style={{
            background: "var(--bg-card)", border: "1.5px solid var(--accent)", borderRadius: 16,
            padding: 24, maxWidth: 340, width: "100%", textAlign: "center",
          }} onClick={(e) => e.stopPropagation()}>
            <div style={{ fontSize: "2.5rem", marginBottom: 8 }}>{DEV_CARD_INFO[selectedCard.card]?.emoji}</div>
            <h3 style={{ fontFamily: "'Cinzel', serif", fontSize: "1.3rem", color: "var(--accent)", marginBottom: 12 }}>{selectedCard.card}</h3>
            <p style={{ fontSize: "0.95rem", lineHeight: 1.5, color: "var(--text)", marginBottom: 20 }}>
              {DEV_CARD_INFO[selectedCard.card]?.desc}
            </p>
            <div style={{ display: "flex", gap: 10 }}>
              <button className="btn btn-secondary" style={{ flex: 1 }} onClick={() => setSelectedCard(null)}>
                Close
              </button>
              <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => {
                playDevCard({ playerId: playerId!, cardIndex: selectedCard.index });
                setSelectedCard(null);
              }}>
                Play Card
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
