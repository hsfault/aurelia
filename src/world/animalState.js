// Shared animal state (no React state in the frame loop).
// groups = [{ key: species, sp, items: [animal] }], written by Animals.jsx.
// An animal with `skinned` set is drawn by SkinnedAnimals.jsx instead of its simple shape.
export const animalState = { groups: [] }
