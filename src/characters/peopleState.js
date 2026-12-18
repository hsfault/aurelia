// Shared between the simple instanced people (Npcs.jsx) and the animated ones (SkinnedPeople.jsx)
export const people = {
  all: null, // every NPC (the player is the last entry), set by Npcs.jsx
  skinned: new Uint8Array(1024), // 1 = this NPC is drawn by an animated model right now
  playerSkinned: false, // true once the animated player model is ready
}
