// Circle clouds and a 3D orb for the same people.
// Circle: one packed color cloud per ancestral line, surname hexes on the rim.
// Orb: generation 0 in the core, parents and children on the equator, everyone else on the shell.

export const DISC_RADIUS = 340;
export const HEX_RADIUS = 368;
export const FIELD_RADIUS = 430;
export const ORB_RADIUS = 268;
export const MAX_ORB_PEOPLE = 900;

const CELL = 16;

function hash01(str) {
  let h = 2166136261;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

export function surnameMark(surname) {
  const parts = String(surname || "?").split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return parts[0].slice(0, 2).toUpperCase();
}

function isHome(line) {
  return String(line || "").toLowerCase() === "home";
}

function surnameKey(surname) {
  const s = String(surname || "").trim();
  if (!s || s.toLowerCase() === "living") return "";
  return s;
}

function bandOf(gen) {
  const g = Number(gen) || 0;
  if (g === 0) return "core";
  if (Math.abs(g) === 1) return "belt";
  return "shell";
}

function fibSphere(index, count, radius) {
  const n = Math.max(1, count);
  const y = n === 1 ? 0 : 1 - (index / (n - 1)) * 2;
  const ring = Math.sqrt(Math.max(0, 1 - y * y));
  const theta = Math.PI * (3 - Math.sqrt(5)) * index;
  return {
    ox: Math.cos(theta) * ring * radius,
    oy: y * radius,
    oz: Math.sin(theta) * ring * radius,
  };
}

function anchorFor(line, count) {
  if (isHome(line)) return { x: 0, y: 0, spread: 120 };
  const angle = hash01(line) * Math.PI * 2;
  const dist = 90 + hash01(`${line}:d`) * 70;
  const spread = Math.min(240, 72 + Math.sqrt(count) * 26);
  return { x: Math.cos(angle) * dist, y: Math.sin(angle) * dist, spread };
}

function nodeSize(person, unit) {
  if (person.root) return 34 + unit * 8;
  if (person.wall) return 22 + unit * 8;
  if (Math.abs(Number(person.gen) || 0) <= 1) return 18 + unit * 8;
  return 14 + unit * 7;
}

function buildIndex(particles) {
  const map = new Map();
  for (const particle of particles) {
    const key = `${Math.floor(particle.x / CELL)},${Math.floor(particle.y / CELL)}`;
    let bucket = map.get(key);
    if (!bucket) {
      bucket = [];
      map.set(key, bucket);
    }
    bucket.push(particle);
  }
  return map;
}

function relax(particles) {
  const cell = 22;
  const steps = particles.length > 650 ? 32 : particles.length > 320 ? 48 : 70;
  for (let step = 0; step < steps; step++) {
    const grid = new Map();
    for (const particle of particles) {
      const key = `${Math.floor(particle.x / cell)},${Math.floor(particle.y / cell)}`;
      let bucket = grid.get(key);
      if (!bucket) {
        bucket = [];
        grid.set(key, bucket);
      }
      bucket.push(particle);
    }
    for (const particle of particles) {
      const gx = Math.floor(particle.x / cell);
      const gy = Math.floor(particle.y / cell);
      const body = particle.size * 0.42;
      for (let iy = gy - 2; iy <= gy + 2; iy++) {
        for (let ix = gx - 2; ix <= gx + 2; ix++) {
          const bucket = grid.get(`${ix},${iy}`);
          if (!bucket) continue;
          for (const other of bucket) {
            if (other === particle) continue;
            let dx = particle.x - other.x;
            let dy = particle.y - other.y;
            let dist = Math.hypot(dx, dy);
            const min = body + other.size * 0.42;
            if (dist >= min) continue;
            if (dist < 0.01) {
              dx = (hash01(particle.id) - 0.5) * 2;
              dy = (hash01(other.id) - 0.5) * 2;
              dist = Math.hypot(dx, dy) || 1;
            }
            const push = ((min - dist) / dist) * 0.45;
            particle.x += dx * push;
            particle.y += dy * push;
          }
        }
      }
      if (particle.root) {
        particle.x *= 0.65;
        particle.y *= 0.65;
      }
      const reach = Math.hypot(particle.x, particle.y);
      const limit = DISC_RADIUS - 2;
      if (reach > limit) {
        particle.x *= limit / reach;
        particle.y *= limit / reach;
      }
    }
  }
}

function placeOrbs(particles) {
  const shell = particles.filter((particle) => particle.band === "shell");
  shell.forEach((particle, index) => {
    const at = fibSphere(index, shell.length, ORB_RADIUS);
    particle.ox = at.ox;
    particle.oy = at.oy;
    particle.oz = at.oz;
  });
  const belt = particles.filter((particle) => particle.band === "belt");
  belt.forEach((particle, index) => {
    const angle = (index / Math.max(1, belt.length)) * Math.PI * 2 + hash01(particle.id) * 0.08;
    const radius = 338 + (hash01(`${particle.id}:b`) - 0.5) * 26;
    particle.ox = Math.cos(angle) * radius;
    particle.oz = Math.sin(angle) * radius;
    particle.oy = (hash01(`${particle.id}:y`) - 0.5) * 34;
  });
  const core = particles.filter((particle) => particle.band === "core");
  core.forEach((particle, index) => {
    const at = fibSphere(index, Math.max(1, core.length), 62);
    particle.ox = at.ox;
    particle.oy = at.oy;
    particle.oz = at.oz;
  });
}

function clampDisc(particle) {
  const reach = Math.hypot(particle.x, particle.y);
  const limit = DISC_RADIUS - 1;
  if (reach > limit) {
    particle.x *= limit / reach;
    particle.y *= limit / reach;
  }
}

/**
 * @param {Array<{id: string, name?: string, surname?: string, line?: string, color?: string, gen?: number, wall?: boolean, collapse?: boolean, root?: boolean}>} people
 */
export function layoutOrbs(people) {
  const list = Array.isArray(people) ? people : [];
  if (!list.length) {
    return { particles: [], sectors: [], wedges: [], index: new Map() };
  }

  const counts = new Map();
  for (const person of list) {
    const line = person.line || person.surname || "other";
    counts.set(line, (counts.get(line) || 0) + 1);
  }

  const particles = [];
  for (const person of list) {
    const line = person.line || person.surname || "other";
    const anchor = anchorFor(line, counts.get(line) || 1);
    const unit = hash01(person.id);
    const spin = hash01(`${person.id}:a`) * Math.PI * 2;
    let radius = anchor.spread * Math.sqrt(unit);
    let x = anchor.x + Math.cos(spin) * radius;
    let y = anchor.y + Math.sin(spin) * radius;
    if (person.root) {
      x = (hash01(person.id) - 0.5) * 16;
      y = (hash01(`${person.id}:y`) - 0.5) * 16;
    }
    const reach = Math.hypot(x, y);
    if (reach > DISC_RADIUS - 6) {
      const scale = (DISC_RADIUS - 6) / reach;
      x *= scale;
      y *= scale;
    }
    particles.push({
      id: person.id,
      name: person.name || "",
      surname: person.surname || "",
      line,
      color: person.color || "#9aa3c7",
      gen: Number(person.gen) || 0,
      wall: Boolean(person.wall),
      collapse: Boolean(person.collapse),
      root: Boolean(person.root),
      x,
      y,
      ax: anchor.x,
      ay: anchor.y,
      ox: x,
      oy: 0,
      oz: y,
      band: bandOf(person.gen),
      size: nodeSize(person, hash01(`${person.id}:s`)),
      alpha: 0.95,
    });
  }

  relax(particles);
  const edge = particles.reduce((max, particle) => Math.max(max, Math.hypot(particle.x, particle.y)), 1);
  const fill = (DISC_RADIUS * 0.97) / edge;
  if (fill > 1.04) {
    for (const particle of particles) {
      particle.x *= fill;
      particle.y *= fill;
      clampDisc(particle);
    }
  } else {
    for (const particle of particles) clampDisc(particle);
  }

  placeOrbs(particles);
  particles.sort((a, b) => a.size - b.size);

  const byLine = new Map();
  for (const particle of particles) {
    let members = byLine.get(particle.line);
    if (!members) {
      members = [];
      byLine.set(particle.line, members);
    }
    members.push(particle);
  }
  const wedges = [...byLine.entries()]
    .filter(([, members]) => members.length >= 2)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([line, members]) => {
      const n = members.length;
      let x = 0;
      let y = 0;
      let ox = 0;
      let oy = 0;
      let oz = 0;
      for (const member of members) {
        x += member.x;
        y += member.y;
        ox += member.ox;
        oy += member.oy;
        oz += member.oz;
      }
      x /= n;
      y /= n;
      ox /= n;
      oy /= n;
      oz /= n;
      const len = Math.hypot(ox, oy, oz);
      if (len < 40) {
        ox = 0;
        oy = 96;
        oz = 24;
      } else {
        ox = (ox / len) * 300;
        oy = (oy / len) * 300;
        oz = (oz / len) * 300;
      }
      return {
        id: line,
        label: isHome(line) ? "Home" : line,
        color: members[0].color,
        count: n,
        x,
        y,
        ox,
        oy,
        oz,
      };
    });

  const bySurname = new Map();
  for (const particle of particles) {
    const surname = surnameKey(particle.surname);
    if (!surname) continue;
    let members = bySurname.get(surname);
    if (!members) {
      members = [];
      bySurname.set(surname, members);
    }
    members.push(particle);
  }
  const ranked = [...bySurname.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const shown = ranked.slice(0, 12);
  const sectors = shown.map(([surname, members], index) => {
    const angle = -Math.PI / 2 + (index / shown.length) * Math.PI * 2;
    return {
      id: `surname:${surname}`,
      surname,
      color: members[0].color || "#9aa3c7",
      count: members.length,
      angle,
      x: Math.cos(angle) * HEX_RADIUS,
      y: Math.sin(angle) * HEX_RADIUS,
      ox: Math.cos(angle) * 430,
      oy: (hash01(surname) - 0.5) * 180,
      oz: Math.sin(angle) * 430,
    };
  });

  return { particles, sectors, wedges, index: buildIndex(particles) };
}

export function pickParticle(index, x, y, radius, prefer) {
  if (!index) return null;
  const cx = Math.floor(x / CELL);
  const cy = Math.floor(y / CELL);
  const reach = Math.max(1, Math.ceil(radius / CELL));
  const limit = radius * radius;
  let best = null;
  let bestD = Infinity;
  let bestMatch = null;
  let bestMatchD = Infinity;

  for (let iy = cy - reach; iy <= cy + reach; iy++) {
    for (let ix = cx - reach; ix <= cx + reach; ix++) {
      const bucket = index.get(`${ix},${iy}`);
      if (!bucket) continue;
      for (const particle of bucket) {
        const dx = particle.x - x;
        const dy = particle.y - y;
        const d = dx * dx + dy * dy;
        if (d > limit) continue;
        if (d < bestD) {
          bestD = d;
          best = particle;
        }
        if (prefer && prefer.has(particle.id) && d < bestMatchD) {
          bestMatchD = d;
          bestMatch = particle;
        }
      }
    }
  }
  return bestMatch || best;
}

export function pickSector(sectors, x, y, radius) {
  let best = null;
  let bestD = radius * radius;
  for (const sector of sectors || []) {
    const dx = sector.x - x;
    const dy = sector.y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = sector;
    }
  }
  return best;
}
