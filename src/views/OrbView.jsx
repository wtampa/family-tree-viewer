import { useEffect, useMemo, useRef, useState } from "react";
import { confidenceColor, lineColor } from "../lib/color.js";
import { selectHivePeople } from "../lib/hiveLayout.js";
import {
  DISC_RADIUS,
  FIELD_RADIUS,
  HEX_RADIUS,
  MAX_ORB_PEOPLE,
  layoutOrbs,
  pickParticle,
  pickSector,
  surnameMark,
} from "../lib/orbLayout.js";

const ORB_TILT = 0.4;

function dotColor(model, id, colorBy) {
  const person = model.person(id);
  if (!person) return "#9aa3c7";
  if (colorBy === "confidence") return confidenceColor(model.conf(id).score);
  const line = model.lineOf(id);
  if (line) return lineColor(line);
  return lineColor(person.surname || "other");
}

function withAlpha(hex, alpha) {
  const raw = String(hex || "").replace("#", "");
  const full = raw.length === 3 ? raw.split("").map((ch) => ch + ch).join("") : raw;
  const n = Number.parseInt(full, 16);
  if (!Number.isFinite(n) || full.length !== 6) return `rgba(154, 163, 199, ${alpha})`;
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function makeSprite(color) {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const r = size / 2;
  const glow = ctx.createRadialGradient(r, r, 0, r, r, r);
  glow.addColorStop(0, "#ffffff");
  glow.addColorStop(0.16, color);
  glow.addColorStop(0.42, withAlpha(color, 0.85));
  glow.addColorStop(0.72, withAlpha(color, 0.22));
  glow.addColorStop(1, withAlpha(color, 0));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

function projectOrb(ox, oy, oz, yaw, cam, size) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const x = ox * c + oz * s;
  const z = -ox * s + oz * c;
  const ct = Math.cos(ORB_TILT);
  const st = Math.sin(ORB_TILT);
  const y2 = oy * ct - z * st;
  const z2 = oy * st + z * ct;
  const depth = 980 / (980 - z2);
  return {
    x: size.w / 2 + (x * depth + cam.x) * cam.k,
    y: size.h / 2 + (y2 * depth + cam.y) * cam.k,
    z: z2,
    depth,
  };
}

function rotate(x, y, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: x * c - y * s, y: x * s + y * c };
}

function screenOf(x, y, cam, size, spin) {
  const p = rotate(x, y, spin);
  return {
    x: size.w / 2 + (p.x + cam.x) * cam.k,
    y: size.h / 2 + (p.y + cam.y) * cam.k,
  };
}

function worldOf(sx, sy, cam, size, spin) {
  const rx = (sx - size.w / 2) / cam.k - cam.x;
  const ry = (sy - size.h / 2) / cam.k - cam.y;
  return rotate(rx, ry, -spin);
}

function hexPath(ctx, x, y, radius) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const angle = Math.PI / 6 + (i * Math.PI) / 3;
    const px = x + Math.cos(angle) * radius;
    const py = y + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export default function OrbView({
  model,
  rootId,
  query,
  onSelect,
  onHover,
  onLeave,
  exportRef,
  selectedId = null,
  settings = { ancestry: 8, progeny: 6 },
  onSettings,
}) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const sprites = useRef(new Map());
  const cam = useRef({ x: 0, y: 0, k: 1 });
  const fitK = useRef(1);
  const spin = useRef(0);
  const userMoved = useRef(false);
  const size = useRef({ w: 800, h: 600, dpr: 1 });
  const hoverId = useRef(null);
  const drag = useRef(null);
  const fitRef = useRef(() => {});
  const cb = useRef({ onSelect, onHover, onLeave });
  const view = useRef({
    particles: [],
    sectors: [],
    index: new Map(),
    wedges: [],
    match: null,
    focus: null,
    selectedId: null,
  });

  const shot = typeof document !== "undefined" && document.documentElement.classList.contains("shot-mode");
  const [motion, setMotion] = useState(!shot);
  const [speed, setSpeed] = useState(42);
  const [mode, setMode] = useState("circle");
  const [colorBy, setColorBy] = useState("line");
  const [focusSurname, setFocusSurname] = useState(null);
  const treePeople = model.peopleList.length;
  const [scope, setScope] = useState(() => (treePeople > 400 ? "related" : "all"));
  const motionRef = useRef(!shot);
  const speedRef = useRef(42);
  const modeRef = useRef("circle");

  const ancestry = settings.ancestry ?? 8;
  const progeny = settings.progeny ?? 6;

  const layout = useMemo(() => {
    const { gens, ids, truncated, available } = selectHivePeople(model, rootId, {
      scope,
      ancestry,
      progeny,
      maxPersons: MAX_ORB_PEOPLE,
    });
    const collapsed = model.collapsedAncestors(rootId, Math.max(ancestry, 1));
    const people = [];
    for (const id of ids) {
      const person = model.person(id);
      if (!person) continue;
      const line = model.lineOf(id) || person.surname || "other";
      people.push({
        id,
        name: person.name,
        surname: person.surname || "",
        line,
        color: dotColor(model, id, colorBy),
        gen: gens[id] ?? 0,
        wall: Boolean(model.isBrickWall(id)),
        collapse: collapsed.has(id),
        root: id === rootId,
      });
    }
    const placed = layoutOrbs(people);
    return { ...placed, truncated, available, shownCount: people.length };
  }, [model, rootId, scope, ancestry, progeny, colorBy]);

  const match = useMemo(() => {
    if (!query && !focusSurname) return null;
    const found = query ? new Set(model.search(query, 2000)) : null;
    const set = new Set();
    for (const particle of layout.particles) {
      if (focusSurname && String(particle.surname || "").trim() !== focusSurname) continue;
      if (found && !found.has(particle.id)) continue;
      set.add(particle.id);
    }
    return set;
  }, [layout, query, focusSurname, model]);

  view.current = {
    particles: layout.particles,
    sectors: layout.sectors,
    wedges: layout.wedges,
    index: layout.index,
    match,
    focus: focusSurname,
    selectedId,
  };

  useEffect(() => {
    if (!focusSurname) return;
    if (!layout.sectors.some((sector) => sector.surname === focusSurname)) setFocusSurname(null);
  }, [layout, focusSurname]);

  useEffect(() => {
    cb.current = { onSelect, onHover, onLeave };
  }, [onSelect, onHover, onLeave]);

  useEffect(() => {
    motionRef.current = motion;
    speedRef.current = speed;
    modeRef.current = mode;
  }, [motion, speed, mode]);

  useEffect(() => {
    if (!exportRef) return undefined;
    exportRef.current = { kind: "canvas", node: () => canvasRef.current };
    return () => {
      const node = exportRef.current?.node?.();
      if (node && node === canvasRef.current) exportRef.current = null;
    };
  }, [exportRef]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return undefined;
    const ctx = canvas.getContext("2d");

    const fit = () => {
      const { w, h } = size.current;
      const k = (Math.min(w, h) * 0.86) / (2 * FIELD_RADIUS);
      fitK.current = k;
      if (!userMoved.current) {
        cam.current.x = 0;
        cam.current.y = 0;
        cam.current.k = k;
      }
    };
    fitRef.current = () => {
      userMoved.current = false;
      fit();
    };

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      size.current = { w: Math.max(1, rect.width), h: Math.max(1, rect.height), dpr };
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      fit();
    };

    const spriteFor = (color) => {
      const key = color || "#9aa3c7";
      let sprite = sprites.current.get(key);
      if (!sprite) {
        sprite = makeSprite(key);
        sprites.current.set(key, sprite);
      }
      return sprite;
    };

    const paintMarkers = (scene) => {
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      for (const particle of scene.particles) {
        if (!particle.visible) continue;
        const bright = !scene.match || scene.match.has(particle.id);
        if (!bright) continue;
        const radius = Math.max(4, (particle.sSize || 12) * 0.32);
        if (particle.wall) {
          ctx.beginPath();
          ctx.strokeStyle = "#ff5f6d";
          ctx.lineWidth = 1.6;
          ctx.arc(particle.sx, particle.sy, radius + 2, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (particle.collapse) {
          ctx.beginPath();
          ctx.strokeStyle = "#ffd34d";
          ctx.lineWidth = 1.6;
          ctx.arc(particle.sx, particle.sy, radius + 5, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      const id = hoverId.current || scene.selectedId;
      const marked = id ? scene.particles.find((particle) => particle.id === id) : null;
      if (marked?.visible) {
        ctx.beginPath();
        ctx.strokeStyle = "#f4f6fb";
        ctx.lineWidth = 1.5;
        ctx.arc(marked.sx, marked.sy, Math.max(8, (marked.sSize || 16) * 0.4), 0, Math.PI * 2);
        ctx.stroke();
      }
    };

    const paintLabels = (scene, project) => {
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "500 11px Inter, Segoe UI, sans-serif";
      for (const wedge of scene.wedges || []) {
        const at = project(wedge);
        if (!at || at.z < -40) continue;
        ctx.fillStyle = "rgba(244, 244, 255, 0.82)";
        ctx.fillText(`${wedge.label} · ${wedge.count}`, at.x, at.y);
      }
    };

    const paintCircle = (scene, camera, angle) => {
      const { w, h } = size.current;
      const cx = w / 2 + camera.x * camera.k;
      const cy = h / 2 + camera.y * camera.k;
      const disc = DISC_RADIUS * camera.k;

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, disc * 1.08, 0, Math.PI * 2);
      ctx.clip();
      const step = 26 * camera.k;
      const reach = Math.ceil((disc * 1.08) / step) + 1;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.045)";
      ctx.lineWidth = 1;
      for (let row = -reach; row <= reach; row++) {
        for (let col = -reach; col <= reach; col++) {
          const hx = cx + col * step * 1.5;
          const hy = cy + row * step * 1.732 + (Math.abs(col) % 2) * step * 0.866;
          hexPath(ctx, hx, hy, step * 0.52);
          ctx.stroke();
        }
      }
      ctx.restore();

      ctx.strokeStyle = "rgba(244, 244, 255, 0.08)";
      ctx.beginPath();
      ctx.arc(cx, cy, disc, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, HEX_RADIUS * camera.k, 0, Math.PI * 2);
      ctx.stroke();

      const drawParticle = (particle, bright) => {
        const at = screenOf(particle.x, particle.y, camera, size.current, angle);
        const spriteSize = particle.size * camera.k * (particle.root ? 1.15 : 1);
        particle.sx = at.x;
        particle.sy = at.y;
        particle.sSize = spriteSize;
        particle.visible = !(at.x < -40 || at.y < -40 || at.x > w + 40 || at.y > h + 40);
        if (!particle.visible) return;
        ctx.globalAlpha = bright ? particle.alpha : 0.08;
        const sprite = spriteFor(particle.color);
        ctx.drawImage(sprite, at.x - spriteSize / 2, at.y - spriteSize / 2, spriteSize, spriteSize);
      };

      ctx.globalCompositeOperation = "source-over";
      const focused = scene.match;
      if (!focused) {
        for (const particle of scene.particles) drawParticle(particle, true);
      } else {
        for (const particle of scene.particles) {
          if (!focused.has(particle.id)) drawParticle(particle, false);
        }
        for (const particle of scene.particles) {
          if (focused.has(particle.id)) drawParticle(particle, true);
        }
      }
      ctx.globalAlpha = 1;
      paintMarkers(scene);
      paintLabels(scene, (wedge) => screenOf(wedge.x, wedge.y, camera, size.current, angle));

      for (const sector of scene.sectors) {
        const at = screenOf(sector.x, sector.y, camera, size.current, angle);
        sector.sx = at.x;
        sector.sy = at.y;
        const dim = scene.focus && scene.focus !== sector.surname;
        const radius = Math.max(8, 14 * Math.min(1.35, camera.k / (fitK.current || 1)));
        ctx.globalAlpha = dim ? 0.28 : 0.95;
        ctx.fillStyle = "rgba(8, 10, 20, 0.9)";
        ctx.strokeStyle = sector.color;
        ctx.lineWidth = sector.surname === scene.focus ? 2.4 : 1.25;
        hexPath(ctx, at.x, at.y, radius);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#f4f4ff";
        ctx.font = "600 10px Inter, Segoe UI, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(surnameMark(sector.surname), at.x, at.y + 0.5);
        ctx.globalAlpha = 1;
      }
    };

    const paintOrbs = (scene, camera, yaw) => {
      const { w, h } = size.current;
      const glowAt = projectOrb(0, 0, 0, yaw, camera, size.current);
      const glowR = 210 * camera.k * glowAt.depth;
      const glow = ctx.createRadialGradient(glowAt.x, glowAt.y, 0, glowAt.x, glowAt.y, glowR);
      glow.addColorStop(0, "rgba(255, 196, 120, 0.22)");
      glow.addColorStop(0.45, "rgba(61, 214, 255, 0.08)");
      glow.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(glowAt.x, glowAt.y, glowR, 0, Math.PI * 2);
      ctx.fill();

      const drawList = [];
      for (const particle of scene.particles) {
        const at = projectOrb(particle.ox, particle.oy, particle.oz, yaw, camera, size.current);
        const boost = particle.band === "core" || particle.band === "belt" ? 1.15 : 0.85;
        particle.sx = at.x;
        particle.sy = at.y;
        particle.sz = at.z;
        particle.sSize = particle.size * camera.k * at.depth * boost * (particle.root ? 1.2 : 1);
        particle.visible = !(at.x < -40 || at.y < -40 || at.x > w + 40 || at.y > h + 40);
        drawList.push(particle);
      }
      drawList.sort((a, b) => a.sz - b.sz);

      ctx.globalCompositeOperation = "lighter";
      for (const particle of drawList) {
        if (!particle.visible) continue;
        const bright = !scene.match || scene.match.has(particle.id);
        ctx.globalAlpha = (bright ? particle.alpha : 0.07) * (0.45 + Math.min(1.2, particle.sSize / (particle.size * camera.k || 1)) * 0.45);
        const sprite = spriteFor(particle.color);
        ctx.drawImage(sprite, particle.sx - particle.sSize / 2, particle.sy - particle.sSize / 2, particle.sSize, particle.sSize);
      }

      paintMarkers(scene);
      paintLabels(scene, (wedge) => {
        const at = projectOrb(wedge.ox, wedge.oy, wedge.oz, yaw, camera, size.current);
        return { x: at.x, y: at.y, z: at.z };
      });

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const sector of scene.sectors) {
        const at = projectOrb(sector.ox, sector.oy, sector.oz, yaw, camera, size.current);
        sector.sx = at.x;
        sector.sy = at.y;
        sector.sz = at.z;
        const dim = scene.focus && scene.focus !== sector.surname;
        const radius = Math.max(7, 13 * at.depth);
        ctx.globalAlpha = (dim ? 0.28 : 0.95) * (at.z > -40 ? 1 : 0.45);
        ctx.fillStyle = "rgba(8, 10, 20, 0.9)";
        ctx.strokeStyle = sector.color;
        ctx.lineWidth = sector.surname === scene.focus ? 2.4 : 1.25;
        hexPath(ctx, at.x, at.y, radius);
        ctx.fill();
        ctx.stroke();
        if (at.z > -40) {
          ctx.fillStyle = "#f4f4ff";
          ctx.font = "600 10px Inter, Segoe UI, sans-serif";
          ctx.fillText(surnameMark(sector.surname), at.x, at.y + 0.5);
        }
        ctx.globalAlpha = 1;
      }
    };

    const paint = () => {
      const { w, h, dpr } = size.current;
      const camera = cam.current;
      const angle = spin.current;
      const scene = view.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#06070d";
      ctx.fillRect(0, 0, w, h);
      if (modeRef.current === "orbs") paintOrbs(scene, camera, angle);
      else paintCircle(scene, camera, angle);
    };

    const hitOrb = (sx, sy, scene) => {
      let best = null;
      let bestD = Infinity;
      let bestMatch = null;
      let bestMatchD = Infinity;
      for (const particle of scene.particles) {
        if (!particle.visible) continue;
        const dx = particle.sx - sx;
        const dy = particle.sy - sy;
        const d = dx * dx + dy * dy;
        const reach = Math.max(10, particle.sSize * 0.42);
        if (d > reach * reach) continue;
        if (d < bestD) {
          bestD = d;
          best = particle;
        }
        if (scene.match && scene.match.has(particle.id) && d < bestMatchD) {
          bestMatchD = d;
          bestMatch = particle;
        }
      }
      if (bestMatch || best) return { kind: "particle", particle: bestMatch || best };
      let sector = null;
      let sectorD = 22 * 22;
      for (const item of scene.sectors) {
        if (item.sx == null || item.sz < -40) continue;
        const dx = item.sx - sx;
        const dy = item.sy - sy;
        const d = dx * dx + dy * dy;
        if (d < sectorD) {
          sectorD = d;
          sector = item;
        }
      }
      return sector ? { kind: "sector", sector } : null;
    };

    const hit = (event) => {
      const rect = canvas.getBoundingClientRect();
      const sx = event.clientX - rect.left;
      const sy = event.clientY - rect.top;
      const scene = view.current;
      if (modeRef.current === "orbs") return hitOrb(sx, sy, scene);
      const world = worldOf(sx, sy, cam.current, size.current, spin.current);
      const radius = Math.max(8, 14 / cam.current.k);
      const particle = pickParticle(scene.index, world.x, world.y, radius, scene.match);
      if (particle) return { kind: "particle", particle };
      const sector = pickSector(scene.sectors, world.x, world.y, Math.max(16, 20 / cam.current.k));
      if (sector) return { kind: "sector", sector };
      return null;
    };

    const setHover = (target) => {
      if (target?.kind === "particle") {
        if (hoverId.current === target.particle.id) return;
        hoverId.current = target.particle.id;
        cb.current.onHover?.(target.particle.id);
        return;
      }
      if (hoverId.current) {
        hoverId.current = null;
        cb.current.onLeave?.();
      }
    };

    const onPointerDown = (event) => {
      canvas.setPointerCapture(event.pointerId);
      drag.current = { x: event.clientX, y: event.clientY, moved: false };
    };
    const onPointerMove = (event) => {
      if (drag.current) {
        const dx = event.clientX - drag.current.x;
        const dy = event.clientY - drag.current.y;
        if (!drag.current.moved && dx * dx + dy * dy > 16) drag.current.moved = true;
        if (drag.current.moved) {
          userMoved.current = true;
          cam.current.x += dx / cam.current.k;
          cam.current.y += dy / cam.current.k;
          drag.current.x = event.clientX;
          drag.current.y = event.clientY;
          canvas.style.cursor = "grabbing";
        }
        return;
      }
      const target = hit(event);
      canvas.style.cursor = target ? "pointer" : "grab";
      setHover(target);
    };
    const onPointerUp = (event) => {
      const wasDrag = drag.current?.moved;
      drag.current = null;
      canvas.style.cursor = "grab";
      if (wasDrag) return;
      const target = hit(event);
      if (!target) {
        setFocusSurname(null);
        return;
      }
      if (target.kind === "sector") {
        setFocusSurname((current) => (current === target.sector.surname ? null : target.sector.surname));
        return;
      }
      cb.current.onSelect?.(target.particle.id, { reroot: !event.shiftKey });
    };
    const onPointerLeave = () => {
      if (drag.current) return;
      setHover(null);
    };
    const onWheel = (event) => {
      event.preventDefault();
      userMoved.current = true;
      const rect = canvas.getBoundingClientRect();
      const sx = event.clientX - rect.left;
      const sy = event.clientY - rect.top;
      const factor = event.deltaY < 0 ? 1.08 : 0.92;
      const next = Math.min(fitK.current * 6, Math.max(fitK.current * 0.45, cam.current.k * factor));
      let anchorX = (sx - size.current.w / 2) / cam.current.k - cam.current.x;
      let anchorY = (sy - size.current.h / 2) / cam.current.k - cam.current.y;
      if (modeRef.current !== "orbs") {
        const world = worldOf(sx, sy, cam.current, size.current, spin.current);
        const turned = rotate(world.x, world.y, spin.current);
        anchorX = turned.x;
        anchorY = turned.y;
      }
      cam.current.k = next;
      cam.current.x = (sx - size.current.w / 2) / next - anchorX;
      cam.current.y = (sy - size.current.h / 2) / next - anchorY;
    };
    const onDoubleClick = () => {
      userMoved.current = false;
      fit();
    };

    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointerleave", onPointerLeave);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    canvas.addEventListener("dblclick", onDoubleClick);

    let alive = true;
    let last = performance.now();
    const loop = (now) => {
      if (!alive) return;
      const dt = Math.min(48, now - last);
      last = now;
      if (!document.hidden) {
        if (motionRef.current && speedRef.current > 0) {
          const rate = speedRef.current / 100;
          spin.current += dt * (modeRef.current === "orbs" ? 0.00062 : 0.00014) * rate;
        }
        paint();
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);

    return () => {
      alive = false;
      ro.disconnect();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointerleave", onPointerLeave);
      canvas.removeEventListener("wheel", onWheel);
      canvas.removeEventListener("dblclick", onDoubleClick);
    };
  }, []);

  const shown = match ? match.size : layout.shownCount;

  return (
    <div className="chart-wrap">
      <div className="chart-toolbar">
        <button type="button" className={mode === "circle" ? "on" : ""} aria-pressed={mode === "circle"} onClick={() => setMode("circle")}>Circle</button>
        <button type="button" className={mode === "orbs" ? "on" : ""} aria-pressed={mode === "orbs"} onClick={() => setMode("orbs")}>3D orbs</button>
        <button type="button" className={motion ? "on" : ""} aria-pressed={motion} onClick={() => setMotion((value) => !value)}>Motion</button>
        <label>Speed
          <input type="range" min="0" max="100" value={speed} aria-label="Motion speed" onChange={(event) => setSpeed(Number(event.target.value))} />
        </label>
        <label>Color by
          <select value={colorBy} onChange={(event) => setColorBy(event.target.value)}>
            <option value="line">ancestral line</option>
            <option value="confidence">confidence</option>
          </select>
        </label>
        <label>Scope
          <select value={scope} onChange={(event) => setScope(event.target.value)}>
            <option value="all">everyone</option>
            <option value="related">root's ancestors + descendants</option>
          </select>
        </label>
        <label>Ancestors <input type="range" min="0" max="12" value={ancestry} onChange={(event) => onSettings?.({ ancestry: Number(event.target.value) })} /> <b>{ancestry}</b></label>
        <label>Descendants <input type="range" min="0" max="10" value={progeny} onChange={(event) => onSettings?.({ progeny: Number(event.target.value) })} /> <b>{progeny}</b></label>
        <button type="button" onClick={() => fitRef.current()}>Fit</button>
        <span className="hive-count" title={layout.truncated ? "Capped for speed — tighten the generation window" : undefined}>
          {shown} {match ? "match" : "people"}
          {!match && layout.shownCount < layout.available ? ` · of ${layout.available}` : ""}
          {layout.truncated ? " · capped" : ""}
          {focusSurname ? ` · ${focusSurname}` : ""}
        </span>
        <span className="hint-text">Drag to pan · scroll to zoom · click a person · rim hex filters a surname · red halo = brick wall · gold ring = collapse</span>
      </div>
      <div className="chart-stage orb-stage" ref={wrapRef}>
        <canvas className="chart-canvas" ref={canvasRef} aria-label="Family circle. Drag to pan, scroll to zoom, click a person to open them. Switch to 3D orbs for the sphere." />
      </div>
    </div>
  );
}
