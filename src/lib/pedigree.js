/** Home ahnentafel completeness. A work list, not a statistics dashboard. */
export function homePedigreeRows(model, maxGens = 8) {
  const homeId = model.homeId;
  if (!homeId || !model.person(homeId)) return [];
  const slots = model.ahnentafelSlots(homeId, maxGens);
  const byGen = new Map();
  for (const s of slots) {
    if (!byGen.has(s.g)) byGen.set(s.g, []);
    byGen.get(s.g).push(s);
  }
  const rows = [];
  for (let g = 0; g <= maxGens; g++) {
    const expected = 2 ** g;
    const filledSlots = byGen.get(g) || [];
    if (g > 0 && !filledSlots.length && !(byGen.get(g - 1) || []).length) break;
    const people = [];
    const seen = new Set();
    for (const s of filledSlots) {
      if (seen.has(s.pid)) continue;
      seen.add(s.pid);
      people.push(s.pid);
    }
    let missingVital = 0;
    let uncitedVital = 0;
    const work = [];
    for (const pid of people) {
      const v = model.vitals(pid);
      const c = model.conf(pid);
      const missBirth = !v.birthLike;
      const missDeath = !v.deathLike && !c.living;
      const birthFact = c.facts?.find((f) => f.key === "birth");
      const deathFact = c.facts?.find((f) => f.key === "death");
      const uncitedBirth = Boolean(v.birthLike && birthFact && birthFact.has && !birthFact.score);
      const uncitedDeath = Boolean(v.deathLike && deathFact && deathFact.has && !deathFact.score);
      if (missBirth || missDeath) missingVital += 1;
      if (uncitedBirth || uncitedDeath) uncitedVital += 1;
      if (missBirth || missDeath || uncitedBirth || uncitedDeath) {
        work.push({
          pid,
          missBirth,
          missDeath,
          uncitedBirth,
          uncitedDeath,
        });
      }
    }
    rows.push({
      generation: g,
      expected,
      filled: filledSlots.length,
      missingSlots: Math.max(0, expected - filledSlots.length),
      missingVital,
      uncitedVital,
      work,
    });
  }
  return rows;
}
