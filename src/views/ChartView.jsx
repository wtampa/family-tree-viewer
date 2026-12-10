import { useEffect, useMemo, useRef, useState } from "react";
import * as f3 from "family-chart";
import "family-chart/styles/family-chart.css";
import { pedigreeData } from "../lib/chart-data.js";
import { confidenceColor } from "../lib/color.js";
import { initials, plural } from "../lib/format.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function ring(score, size = 44) {
  const r = (size - 4) / 2;
  const c = 2 * Math.PI * r;
  const dash = (Math.max(0, Math.min(100, score || 0)) / 100) * c;
  return `<svg class="ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="rgba(255,255,255,.10)" stroke-width="3" fill="none"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" stroke="${confidenceColor(score)}" stroke-width="3" fill="none"
      stroke-dasharray="${dash.toFixed(1)} ${c.toFixed(1)}" stroke-linecap="round" transform="rotate(-90 ${size / 2} ${size / 2})"/>
  </svg>`;
}

export function cardHtml(d, { compact = false, collapse = false, siblingCount = 0 } = {}) {
  const x = d.data.data;
  if (d.data.to_add || d.data.unknown) {
    return `<div class="card-inner ft-card ft-card-empty"><div class="ft-name">Unknown</div></div>`;
  }
  const name = `${x["first name"] || ""} ${x["last name"] || ""}`.trim() || "(unnamed)";
  const years = x.birthday || x.deathday ? `${x.birthday || "?"} – ${x.deathday || (x.living ? "" : "?")}` : "";
  const place = x.birthPlace || x.deathPlace || "";
  const avatar = x.avatar
    ? `<img class="ft-avatar" src="${esc(x.avatar)}" alt="" loading="lazy"/>`
    : `<div class="ft-avatar ft-avatar-init" style="--c:${esc(x.color)}">${esc(initials(name))}</div>`;
  return `
    <div class="card-inner ft-card ${x.wall ? "ft-wall" : ""} ${x.placeholder ? "ft-placeholder" : ""} ${d.data.main ? "ft-main" : ""} ${collapse ? "ft-collapse" : ""}" style="--line:${esc(x.color)}">
      <div class="ft-avatar-wrap">${avatar}${ring(x.confidence, 48)}</div>
      <div class="ft-text">
        <div class="ft-name">${esc(name)}</div>
        ${years ? `<div class="ft-years">${esc(years)}</div>` : ""}
        ${!compact && place ? `<div class="ft-place">${esc(place)}</div>` : ""}
      </div>
      ${x.wall ? `<div class="ft-badge" title="Brick wall: parents unknown">wall</div>` : ""}
      ${collapse ? `<div class="ft-diamond" title="Pedigree collapse: this person occupies two ancestor slots">◇</div>` : ""}
      ${siblingCount > 0 ? `<button type="button" class="ft-sib-btn" data-pid="${esc(d.data.id)}" title="Brothers and sisters, and their spouses. Their children stay off this chart.">${esc(plural(siblingCount, "sibling"))}</button>` : ""}
    </div>`;
}

/** family-chart throws `no parents` when siblings are on but the main card has no parent nodes (ancestry depth 0). */
function safeUpdateTree(chart, opts, { allowSiblings } = {}) {
  try {
    chart.updateTree(opts);
  } catch (e) {
    if (!/no parents/i.test(e?.message || "") || allowSiblings === false) throw e;
    chart.setShowSiblingsOfMain(false);
    chart.updateTree(opts);
  }
}

function siblingStripEntries(model, pid) {
  return model.siblings(pid).map((id) => ({
    id,
    name: model.person(id)?.name || id,
    years: model.years(id),
    color: model.colorOf(id),
    spouses: model.spouses(id).map((sid) => ({
      id: sid,
      name: model.person(sid)?.name || sid,
      years: model.years(sid),
    })),
  }));
}

function SiblingStrip({ model, pid, top, left, placeLeft, maxHeight, onFocus }) {
  const anchor = model.person(pid);
  const rows = siblingStripEntries(model, pid);
  if (!anchor || !rows.length) return null;
  return (
    <div
      className={`sib-strip ${placeLeft ? "from-left" : ""}`}
      style={{ top, left, maxHeight }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <h4>Siblings of {anchor.name}</h4>
      {rows.map((row) => (
        <div key={row.id} className="sib-card" style={{ "--line": row.color }}>
          <button type="button" className="sib-person" onClick={() => onFocus(row.id)}>
            <div className="ft-name">{row.name}</div>
            {row.years ? <div className="ft-years">{row.years}</div> : null}
          </button>
          {row.spouses.map((sp) => (
            <button type="button" key={sp.id} className="sib-spouse" onClick={() => onFocus(sp.id)}>
              spouse · {sp.name}{sp.years ? ` · ${sp.years}` : ""}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * Pedigree / Descendants / Hourglass with family-chart.
 */
export default function ChartView({ model, mode, rootId, onSelect, onHover, onLeave, settings, onSettings, exportRef }) {
  const stageRef = useRef(null);
  const contRef = useRef(null);
  const chartRef = useRef(null);
  const collapsedRef = useRef(null);
  const toggleStripRef = useRef(null);
  const focusRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [chartError, setChartError] = useState("");
  const [strip, setStrip] = useState(null);

  const ancestry = mode === "descendants" ? 0 : Math.max(0, Math.min(12, Number(settings.ancestry) || 0));
  const progeny = mode === "pedigree" ? 0 : Math.max(0, Math.min(10, Number(settings.progeny) || 0));
  const showSiblings = Boolean(settings.siblings && ancestry > 0);

  const collapsed = useMemo(() => model.collapsedAncestors(rootId, Math.max(ancestry, 1)), [model, rootId, ancestry]);
  collapsedRef.current = collapsed;

  const data = useMemo(
    () => pedigreeData(model, { rootId, ancestry, progeny, siblings: showSiblings }),
    [model, rootId, ancestry, progeny, showSiblings],
  );

  // create chart once per dataset
  useEffect(() => {
    const cont = contRef.current;
    if (!cont) return;
    cont.innerHTML = "";
    if (!data.length) {
      setChartError("This person is not in the tree.");
      return;
    }
    try {
      const chart = f3
        .createChart(cont, data)
        .setTransitionTime(650)
        .setCardXSpacing(settings.compact ? 210 : 260)
        .setCardYSpacing(settings.compact ? 130 : 170)
        .setSingleParentEmptyCard(false)
        .setShowSiblingsOfMain(showSiblings)
        .setAncestryDepth(ancestry)
        .setProgenyDepth(progeny);
      if (settings.horizontal) chart.setOrientationHorizontal(); else chart.setOrientationVertical();

      const card = chart
        .setCardHtml()
        .setStyle("rect")
        .setCardInnerHtmlCreator((d) => cardHtml(d, {
          compact: settings.compact,
          collapse: collapsedRef.current?.has(d.data.id),
          siblingCount: model.siblings(d.data.id).length,
        }))
        .setOnHoverPathToMain()
        .setOnCardClick((e, d) => {
          if (e.target.closest(".ft-sib-btn")) return;
          const id = d.data.id;
          if (e.shiftKey || e.ctrlKey || e.metaKey) { onSelect?.(id, { reroot: false }); return; }
          onSelect?.(id, { reroot: true });
          chart.updateMainId(id);
          safeUpdateTree(chart, { tree_position: "main_to_middle" }, { allowSiblings: showSiblings });
        })
        .setOnCardUpdate(function (d) {
          const el = this.querySelector(".card");
          if (!el) return;
          el.addEventListener("mouseenter", () => onHover?.(d.data.id));
          el.addEventListener("mouseleave", () => onLeave?.());
          const btn = el.querySelector(".ft-sib-btn");
          if (!btn) return;
          btn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            ev.preventDefault();
            toggleStripRef.current?.(d.data.id, btn);
          });
        });
      chart.updateMainId(rootId);
      safeUpdateTree(chart, { initial: true, tree_position: "fit" }, { allowSiblings: showSiblings });
      chartRef.current = { chart, card, applied: JSON.stringify([ancestry, progeny, showSiblings, rootId]) };
      setChartError("");
      setReady(true);
    } catch (e) {
      chartRef.current = null;
      setChartError(e?.message || "The chart could not be drawn.");
    }
    return () => { chartRef.current = null; setStrip(null); cont.innerHTML = ""; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, settings.horizontal, settings.compact]);

  // update depth / siblings / root
  useEffect(() => {
    const ref = chartRef.current;
    const c = ref?.chart;
    if (!c) return;
    const key = JSON.stringify([ancestry, progeny, showSiblings, rootId]);
    if (ref.applied === key) return;
    const rootChanged = c.store.getMainId?.() !== rootId;
    ref.applied = key;
    c.setAncestryDepth(ancestry).setProgenyDepth(progeny).setShowSiblingsOfMain(showSiblings);
    if (rootId && rootChanged) c.updateMainId(rootId);
    safeUpdateTree(c, { tree_position: rootChanged ? "main_to_middle" : "fit" }, { allowSiblings: showSiblings });
  }, [ancestry, progeny, showSiblings, rootId, ready]);

  useEffect(() => {
    if (exportRef) exportRef.current = { node: () => contRef.current, kind: "html" };
  }, [exportRef]);

  toggleStripRef.current = (pid, btn) => {
    setStrip((cur) => {
      if (cur?.pid === pid) {
        btn.classList.remove("on");
        return null;
      }
      const stage = stageRef.current;
      const card = btn.closest(".card");
      if (!stage || !card) return null;
      const sb = stage.getBoundingClientRect();
      const cb = card.getBoundingClientRect();
      const width = 280;
      const gap = 10;
      const roomRight = sb.right - cb.right;
      const placeLeft = roomRight < width + gap && (cb.left - sb.left) > roomRight;
      const top = Math.max(8, Math.min(cb.top - sb.top, Math.max(8, sb.height - 160)));
      contRef.current?.querySelectorAll(".ft-sib-btn.on").forEach((b) => b.classList.remove("on"));
      btn.classList.add("on");
      return {
        pid,
        top,
        left: placeLeft ? cb.left - sb.left - gap : cb.right - sb.left + gap,
        placeLeft,
        maxHeight: Math.max(120, sb.height - top - 8),
      };
    });
  };

  focusRef.current = (id) => {
    setStrip(null);
    const c = chartRef.current?.chart;
    onSelect?.(id, { reroot: true });
    if (!c) return;
    c.updateMainId(id);
    safeUpdateTree(c, { tree_position: "main_to_middle" }, { allowSiblings: showSiblings });
  };

  useEffect(() => {
    if (!strip) {
      contRef.current?.querySelectorAll(".ft-sib-btn.on").forEach((b) => b.classList.remove("on"));
      return;
    }
    const cont = contRef.current;
    const view = cont?.querySelector("#htmlSvg .cards_view");
    const close = (e) => {
      if (e?.target?.closest?.(".ft-sib-btn")) return;
      if (e?.target?.closest?.(".card")) return;
      setStrip(null);
    };
    cont?.addEventListener("pointerdown", close);
    cont?.addEventListener("wheel", close, { passive: true });
    let armed = false;
    const arm = setTimeout(() => { armed = true; }, 80);
    const obs = view ? new MutationObserver(() => { if (armed) setStrip(null); }) : null;
    obs?.observe(view, { attributes: true, attributeFilter: ["style", "transform"] });
    return () => {
      clearTimeout(arm);
      obs?.disconnect();
      cont?.removeEventListener("pointerdown", close);
      cont?.removeEventListener("wheel", close);
    };
  }, [strip]);

  return (
    <div className="chart-wrap">
      <div className="chart-toolbar">
        <label>Ancestors <input type="range" min="0" max="12" value={settings.ancestry} disabled={mode === "descendants"} onChange={(e) => onSettings({ ancestry: Number(e.target.value) })} /> <b>{mode === "descendants" ? "—" : settings.ancestry}</b></label>
        <label>Descendants <input type="range" min="0" max="10" value={settings.progeny} disabled={mode === "pedigree"} onChange={(e) => onSettings({ progeny: Number(e.target.value) })} /> <b>{mode === "pedigree" ? "—" : settings.progeny}</b></label>
        <label className="chk"><input type="checkbox" checked={settings.siblings} disabled={mode === "descendants"} onChange={(e) => onSettings({ siblings: e.target.checked })} /> Siblings</label>
        <label className="chk"><input type="checkbox" checked={settings.horizontal} onChange={(e) => onSettings({ horizontal: e.target.checked })} /> Horizontal</label>
        <label className="chk"><input type="checkbox" checked={settings.compact} onChange={(e) => onSettings({ compact: e.target.checked })} /> Compact</label>
        <button type="button" onClick={() => { const c = chartRef.current?.chart; if (c) safeUpdateTree(c, { tree_position: "fit" }, { allowSiblings: showSiblings }); }}>Fit</button>
        <button type="button" onClick={() => { const c = chartRef.current?.chart; if (!c) return; c.updateMainId(model.homeId); safeUpdateTree(c, { tree_position: "main_to_middle" }, { allowSiblings: showSiblings }); onSelect?.(model.homeId, { reroot: true }); }}>Home</button>
        <span className="hint-text">Click a card to re-center · N siblings opens brothers and sisters · scroll to zoom · drag to pan · Shift-click for details · ◇ = pedigree collapse</span>
      </div>
      {chartError ? <p className="chart-error">{chartError}</p> : null}
      <div className="chart-stage" ref={stageRef}>
        <div className="f3 chart-canvas" ref={contRef} />
        {strip ? (
          <SiblingStrip
            model={model}
            pid={strip.pid}
            top={strip.top}
            left={strip.left}
            placeLeft={strip.placeLeft}
            maxHeight={strip.maxHeight}
            onFocus={(id) => focusRef.current?.(id)}
          />
        ) : null}
      </div>
    </div>
  );
}
