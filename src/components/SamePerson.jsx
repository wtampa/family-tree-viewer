import { useMemo, useState } from "react";
import Portrait from "./Portrait.jsx";

const VITALS = [
  { key: "birth", label: "Birth", types: ["Birth"] },
  { key: "baptism", label: "Baptism", types: ["Baptism", "Christening"] },
  { key: "death", label: "Death", types: ["Death"] },
  { key: "burial", label: "Burial", types: ["Burial", "Cremation"] },
];

function eventsOf(model, pid, types) {
  const p = model.person(pid);
  return (p?.events || [])
    .map((e) => model.events[e.id])
    .filter((e) => e && (!types || types.includes(e.type)));
}

function vitalEvent(model, pid, types) {
  return eventsOf(model, pid, types).sort((a, b) => (a.date?.sort ?? 9e9) - (b.date?.sort ?? 9e9))[0] || null;
}

function eventLabel(model, ev) {
  if (!ev) return "—";
  return [ev.type, ev.date?.text, model.placeName(ev)].filter(Boolean).join(" · ");
}

function nameLabel(p) {
  if (!p) return "—";
  const bits = [p.first, p.surname, p.suffix].filter(Boolean);
  return bits.length ? bits.join(" ") : "(unnamed)";
}

function genderLabel(g) {
  return g === "M" ? "Male" : g === "F" ? "Female" : "Unknown";
}

function Chip({ model, pid, onOpen }) {
  const p = model.person(pid);
  if (!p) return null;
  return (
    <button type="button" className="chip" onClick={() => onOpen?.(pid)}>
      <Portrait model={model} pid={pid} size={36} ring={false} />
      <span className="chip-name">{p.name}</span>
      <span className="chip-years">{model.years(pid)}</span>
    </button>
  );
}

export default function SamePerson({ model, keepId, otherId, busy, canEdit = true, onKeep, onCancel, onOpen }) {
  const [keep, setKeep] = useState(keepId);
  const absorb = keep === keepId ? otherId : keepId;
  const keepP = model.person(keep);
  const absorbP = model.person(absorb);

  const defaults = useMemo(() => {
    const k = model.person(keep);
    const a = model.person(absorb);
    const namesFrom = (!k?.first && !k?.surname && (a?.first || a?.surname)) ? absorb : keep;
    const genderFrom = ((k?.gender || "U") === "U" && a?.gender && a.gender !== "U") ? absorb : keep;
    const vitals = {};
    for (const v of VITALS) {
      const ke = vitalEvent(model, keep, v.types);
      const ae = vitalEvent(model, absorb, v.types);
      vitals[v.key] = ke?.id || ae?.id || "";
    }
    const keepEventIds = new Set((k?.events || []).map((e) => e.id));
    const vitalIds = new Set(VITALS.flatMap((v) => eventsOf(model, absorb, v.types).map((e) => e.id)));
    const eventIds = eventsOf(model, absorb).filter((e) => !vitalIds.has(e.id) && !keepEventIds.has(e.id)).map((e) => e.id);
    const citationIds = (a?.citations || []).filter((id) => !(k?.citations || []).includes(id));
    const noteIds = (a?.notes || []).filter((id) => !(k?.notes || []).includes(id));
    const keepMedia = new Set((k?.media || []).map((m) => m.id || m.ref));
    const mediaIds = (a?.media || []).map((m) => m.id || m.ref).filter((id) => id && !keepMedia.has(id));
    return { namesFrom, genderFrom, vitals, eventIds, citationIds, noteIds, mediaIds };
  }, [model, keep, absorb]);

  const [namesFrom, setNamesFrom] = useState(defaults.namesFrom);
  const [genderFrom, setGenderFrom] = useState(defaults.genderFrom);
  const [vitals, setVitals] = useState(defaults.vitals);
  const [eventIds, setEventIds] = useState(() => new Set(defaults.eventIds));
  const [citationIds, setCitationIds] = useState(() => new Set(defaults.citationIds));
  const [noteIds, setNoteIds] = useState(() => new Set(defaults.noteIds));
  const [mediaIds, setMediaIds] = useState(() => new Set(defaults.mediaIds));

  const switchKeep = (id) => {
    setKeep(id);
    const nextAbsorb = id === keepId ? otherId : keepId;
    const k = model.person(id);
    const a = model.person(nextAbsorb);
    setNamesFrom((!k?.first && !k?.surname && (a?.first || a?.surname)) ? nextAbsorb : id);
    setGenderFrom(((k?.gender || "U") === "U" && a?.gender && a.gender !== "U") ? nextAbsorb : id);
    const nextVitals = {};
    for (const v of VITALS) {
      const ke = vitalEvent(model, id, v.types);
      const ae = vitalEvent(model, nextAbsorb, v.types);
      nextVitals[v.key] = ke?.id || ae?.id || "";
    }
    setVitals(nextVitals);
    const keepEventIds = new Set((k?.events || []).map((e) => e.id));
    const vitalIds = new Set(VITALS.flatMap((v) => eventsOf(model, nextAbsorb, v.types).map((e) => e.id)));
    setEventIds(new Set(eventsOf(model, nextAbsorb).filter((e) => !vitalIds.has(e.id) && !keepEventIds.has(e.id)).map((e) => e.id)));
    setCitationIds(new Set((a?.citations || []).filter((cid) => !(k?.citations || []).includes(cid))));
    setNoteIds(new Set((a?.notes || []).filter((nid) => !(k?.notes || []).includes(nid))));
    const keepMedia = new Set((k?.media || []).map((m) => m.id || m.ref));
    setMediaIds(new Set((a?.media || []).map((m) => m.id || m.ref).filter((mid) => mid && !keepMedia.has(mid))));
  };

  if (!keepP || !absorbP) return <p className="muted">One of these records is no longer in the tree.</p>;

  const toggle = (set, id) => set((cur) => {
    const next = new Set(cur);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const extraEvents = eventsOf(model, absorb).filter((e) => !VITALS.some((v) => v.types.includes(e.type)));
  const extraCites = absorbP.citations || [];
  const extraNotes = (absorbP.notes || []).map((nid) => model.notes[nid]).filter(Boolean);
  const extraMedia = (absorbP.media || []).map((m) => model.media[m.id || m.ref]).filter(Boolean);

  const submit = () => {
    if (!canEdit || !onKeep) return;
    onKeep({
      keepId: keep,
      absorbId: absorb,
      namesFrom,
      genderFrom,
      vitals: {
        birth: vitals.birth || null,
        baptism: vitals.baptism || null,
        death: vitals.death || null,
        burial: vitals.burial || null,
      },
      eventIds: [...eventIds],
      citationIds: [...citationIds],
      noteIds: [...noteIds],
      mediaIds: [...mediaIds],
    });
  };

  return (
    <section className="edit-form same-person">
      <h4>Same person?</h4>
      <p className="muted small">Keep one record. The other ID is absorbed into it. Family links always move onto the kept ID. This does not invent a name.</p>
      <div className="compare-chips">
        <Chip model={model} pid={keep} onOpen={onOpen} />
        <Chip model={model} pid={absorb} onOpen={onOpen} />
      </div>
      <label className="edit-field">
        <span>Keep this record</span>
        <select value={keep} onChange={(e) => switchKeep(e.target.value)}>
          <option value={keepId}>{model.person(keepId)?.name || keepId}</option>
          <option value={otherId}>{model.person(otherId)?.name || otherId}</option>
        </select>
      </label>
      <div className="compare-list">
        <div className="compare-row">
          <b>Name</b>
          <label><input type="radio" name="names" checked={namesFrom === keep} onChange={() => setNamesFrom(keep)} /> {nameLabel(keepP)}</label>
          <label><input type="radio" name="names" checked={namesFrom === absorb} onChange={() => setNamesFrom(absorb)} /> {nameLabel(absorbP)}</label>
        </div>
        <div className="compare-row">
          <b>Gender</b>
          <label><input type="radio" name="gender" checked={genderFrom === keep} onChange={() => setGenderFrom(keep)} /> {genderLabel(keepP.gender)}</label>
          <label><input type="radio" name="gender" checked={genderFrom === absorb} onChange={() => setGenderFrom(absorb)} /> {genderLabel(absorbP.gender)}</label>
        </div>
        {VITALS.map((v) => {
          const ke = vitalEvent(model, keep, v.types);
          const ae = vitalEvent(model, absorb, v.types);
          if (!ke && !ae) return null;
          return (
            <div className="compare-row" key={v.key}>
              <b>{v.label}</b>
              <label><input type="radio" name={v.key} checked={(vitals[v.key] || "") === (ke?.id || "")} onChange={() => setVitals((s) => ({ ...s, [v.key]: ke?.id || "" }))} /> {eventLabel(model, ke)}</label>
              <label><input type="radio" name={v.key} checked={(vitals[v.key] || "") === (ae?.id || "") && Boolean(ae)} onChange={() => setVitals((s) => ({ ...s, [v.key]: ae?.id || "" }))} /> {eventLabel(model, ae)}</label>
            </div>
          );
        })}
      </div>
      {extraEvents.length ? (
        <div className="compare-checks">
          <h5>Other events on the absorbed record</h5>
          {extraEvents.map((e) => (
            <label key={e.id}><input type="checkbox" checked={eventIds.has(e.id)} onChange={() => toggle(setEventIds, e.id)} /> {eventLabel(model, e)}</label>
          ))}
        </div>
      ) : null}
      {extraCites.length ? (
        <div className="compare-checks">
          <h5>Citations</h5>
          {extraCites.map((cid) => {
            const cit = model.citations[cid];
            const src = cit ? model.sources[cit.source] : null;
            return (
              <label key={cid}><input type="checkbox" checked={citationIds.has(cid) || (keepP.citations || []).includes(cid)} disabled={(keepP.citations || []).includes(cid)} onChange={() => toggle(setCitationIds, cid)} /> {src?.title || cid}{cit?.page ? ` · ${cit.page}` : ""}</label>
            );
          })}
        </div>
      ) : null}
      {extraNotes.length ? (
        <div className="compare-checks">
          <h5>Notes</h5>
          {extraNotes.map((n) => (
            <label key={n.id}><input type="checkbox" checked={noteIds.has(n.id) || (keepP.notes || []).includes(n.id)} disabled={(keepP.notes || []).includes(n.id)} onChange={() => toggle(setNoteIds, n.id)} /> {n.text.slice(0, 80) || n.id}</label>
          ))}
        </div>
      ) : null}
      {extraMedia.length ? (
        <div className="compare-checks">
          <h5>Media</h5>
          {extraMedia.map((m) => (
            <label key={m.id}><input type="checkbox" checked={mediaIds.has(m.id) || (keepP.media || []).some((x) => (x.id || x.ref) === m.id)} disabled={(keepP.media || []).some((x) => (x.id || x.ref) === m.id)} onChange={() => toggle(setMediaIds, m.id)} /> {m.description || m.src || m.id}</label>
          ))}
        </div>
      ) : null}
      <p className="muted small">Family links from both records stay with the kept ID.</p>
      <div className="edit-actions">
        <button type="button" disabled={busy || !canEdit || !onKeep} onClick={submit}>Keep this record</button>
        <button type="button" className="ghost" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
    </section>
  );
}
