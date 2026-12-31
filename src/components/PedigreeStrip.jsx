import { homePedigreeRows } from "../lib/pedigree.js";

export default function PedigreeStrip({ model, onOpen }) {
  const rows = homePedigreeRows(model, 8);
  if (!rows.length) return null;
  const home = model.person(model.homeId);
  return (
    <section className="pedigree-strip">
      <h3>Home pedigree</h3>
      <p className="muted small">
        Ancestor slots from {home?.name || "home"}. Filled counts ahnentafel places, including a repeated ◇ ID.
        Missing birth or death and uncited vitals are a work list — nothing here invents a date or a parent.
      </p>
      <table className="table pedigree-table">
        <thead>
          <tr>
            <th>Gen</th>
            <th>Slots filled</th>
            <th>Missing birth or death</th>
            <th>Uncited vitals</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.generation}>
              <td>{r.generation}</td>
              <td>{r.filled} / {r.expected}{r.missingSlots ? <span className="muted"> · {r.missingSlots} empty</span> : null}</td>
              <td>{r.missingVital}</td>
              <td>{r.uncitedVital}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="pedigree-work">
        {rows.flatMap((r) => r.work.map((w) => {
          const p = model.person(w.pid);
          if (!p) return null;
          const bits = [
            w.missBirth ? "no birth" : null,
            w.missDeath ? "no death" : null,
            w.uncitedBirth ? "uncited birth" : null,
            w.uncitedDeath ? "uncited death" : null,
          ].filter(Boolean);
          return (
            <button type="button" key={`${r.generation}-${w.pid}`} className="chip" onClick={() => onOpen?.(w.pid)}>
              <span className="chip-name">{p.name}</span>
              <span className="chip-rel">gen {r.generation}</span>
              <span className="chip-years">{bits.join(" · ")}</span>
            </button>
          );
        }))}
      </div>
    </section>
  );
}
