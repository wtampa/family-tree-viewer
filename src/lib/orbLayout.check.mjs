import assert from "node:assert/strict";
import { DISC_RADIUS, ORB_RADIUS, layoutOrbs, pickParticle } from "./orbLayout.js";

const people = [
  { id: "root", name: "Root Person", surname: "Home", line: "home", color: "#f4f6fb", gen: 0, wall: false, collapse: false, root: true },
  { id: "dad", name: "Dad", surname: "Dadson", line: "Dadson", color: "#3dd6ff", gen: 1, wall: true, collapse: false, root: false },
  { id: "mom", name: "Mom", surname: "Momson", line: "Momson", color: "#ff7cc2", gen: 1, wall: false, collapse: true, root: false },
  { id: "kid", name: "Kid", surname: "Home", line: "home", color: "#f4f6fb", gen: -1, wall: false, collapse: false, root: false },
  { id: "far", name: "Far", surname: "Farson", line: "Farson", color: "#ffd34d", gen: 4, wall: false, collapse: false, root: false },
];

for (let i = 0; i < 40; i++) {
  const line = i % 2 ? "Dadson" : "Momson";
  people.push({
    id: `p${i}`,
    name: `Person ${i}`,
    surname: line,
    line,
    color: i % 2 ? "#3dd6ff" : "#ff7cc2",
    gen: 2 + (i % 3),
    wall: false,
    collapse: false,
    root: false,
  });
}

const layout = layoutOrbs(people);
assert.equal(layout.particles.length, people.length);

for (const particle of layout.particles) {
  const reach = Math.hypot(particle.x, particle.y);
  assert.ok(reach <= DISC_RADIUS + 1e-6, `${particle.id} left the disc at ${reach}`);
}

const byId = new Map(layout.particles.map((particle) => [particle.id, particle]));
const root = byId.get("root");
const dad = byId.get("dad");
const mom = byId.get("mom");
const kid = byId.get("kid");
const far = byId.get("far");

assert.equal(root.band, "core");
assert.ok(Math.hypot(root.ox, root.oy, root.oz) < 90, "root is outside the 3D core");
assert.ok(Math.hypot(root.x, root.y) < 100, "root is not near the disc center");

assert.equal(dad.band, "belt");
assert.equal(dad.wall, true);
assert.equal(dad.collapse, false);
assert.ok(Math.abs(dad.oy) < 50, "parent left the equatorial belt");
assert.ok(Math.hypot(dad.ox, dad.oz) > 200, "parent is not on the belt radius");

assert.equal(mom.band, "belt");
assert.equal(mom.wall, false);
assert.equal(mom.collapse, true);
assert.ok(Math.abs(mom.oy) < 50);

assert.equal(kid.band, "belt");
assert.ok(Math.abs(kid.oy) < 50);

assert.equal(far.band, "shell");
assert.ok(Math.abs(Math.hypot(far.ox, far.oy, far.oz) - ORB_RADIUS) < 1, "shell particle left the sphere");

const hit = pickParticle(layout.index, dad.x, dad.y, 12);
assert.ok(hit, "hit-test missed the parent dot");
assert.equal(hit.id, "dad");
assert.equal(pickParticle(layout.index, 10000, 10000, 8), null);

const empty = layoutOrbs([]);
assert.equal(empty.particles.length, 0);
assert.equal(pickParticle(empty.index, 0, 0, 10), null);

console.log(`orbLayout ok (${layout.particles.length} people, ${layout.sectors.length} surnames)`);
