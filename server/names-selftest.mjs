/** Node-only checks: aliases only — never rewrite the stored display name. */
import {
  fold,
  compact,
  surnameUnits,
  surnameCores,
  visibleAliases,
  identityKeys,
  namesLikelySame,
  scoreNameQuery,
  matchedAlias,
  packPerson,
} from "../src/lib/names.js";

function person(partial) {
  const first = partial.first || "";
  const surname = partial.surname || "";
  const names = partial.names || [{
    type: "Birth Name",
    alt: false,
    first,
    surname,
    surnames: partial.surnames || (surname ? [{ value: surname, prefix: partial.prefix || "", connector: "", prim: true }] : []),
    nick: partial.nick || "",
    call: "",
    suffix: "",
  }];
  return {
    id: partial.id || "I1",
    name: partial.name || [first, surname].filter(Boolean).join(" "),
    first,
    surname,
    suffix: "",
    names,
  };
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

export function selftestNames() {
  let n = 0;
  const ok = (cond, msg) => { n += 1; assert(cond, msg); };

  ok(fold("Ejémplo") === "ejemplo", "accent fold");
  ok(fold("de la Prueba") === "de la prueba", "particle fold");
  ok(compact("de la Prueba") === "delaprueba", "compact particle");

  const units = surnameUnits("de la Prueba y Ejémplo");
  ok(units.length === 2 && units[0] === "de la Prueba" && units[1] === "Ejémplo", `units: ${JSON.stringify(units)}`);
  ok(surnameUnits("Ejémplo-Muéstra").join("|") === "Ejémplo|Muéstra", "hyphen splits");
  ok(surnameUnits("Delgado")[0] === "Delgado", "do not strip inside Delgado");

  const prueba = person({ first: "María", surname: "de la Prueba", prefix: "de la", surnames: [{ value: "Prueba", prefix: "de la", connector: "", prim: true }] });
  ok(prueba.name === "María de la Prueba", "display stays Gramps");
  ok(surnameCores(prueba).includes("prueba"), "core strips de la");
  ok(scoreNameQuery("prueba", prueba) > 0, "search Prueba");
  ok(scoreNameQuery("dela prueba", prueba) > 0, "search dela prueba");
  ok(scoreNameQuery("delaprueba", prueba) > 0, "search delaprueba");
  ok(scoreNameQuery("ejemplo", prueba) === 0, "unrelated surname misses");
  ok(visibleAliases(prueba).some((a) => /prueba/i.test(a) && !/^de la /i.test(a)), "visible stripped particle");
  ok(!visibleAliases(prueba).includes(prueba.name), "visible list does not repeat display");

  const two = person({ first: "Juan", surname: "Ejémplo Muéstra" });
  ok(scoreNameQuery("muestra ejemplo", two) > 0, "apellido order swap");
  ok(scoreNameQuery("Ejémplo Muéstra", two) > 0, "accented query");
  ok(scoreNameQuery("juan ejemplo-muestra", two) > 0, "hyphen query");
  ok(visibleAliases(two).some((a) => /Muéstra Ejémplo|Muestra Ejemplo/i.test(a)), "visible order swap");

  const hyphen = person({ first: "Juan", surname: "Ejémplo-Muéstra" });
  ok(namesLikelySame(two, hyphen), "hyphen vs space are the same person");
  ok(namesLikelySame(person({ first: "Juan", surname: "de la Prueba" }), person({ first: "Juan", surname: "Prueba" })), "particle vs stripped");
  ok(namesLikelySame(person({ first: "María", surname: "Ejémplo Muéstra" }), person({ first: "Maria", surname: "Muestra Ejemplo" })), "accent + order");
  ok(!namesLikelySame(person({ first: "Juan", surname: "Ejémplo" }), person({ first: "Juan", surname: "Ejémplo Muéstra" })), "one vs two surnames stay distinct");

  const keys = identityKeys(person({ first: "Juan", surname: "de la Prueba" }));
  ok(keys.some((k) => k.startsWith("prueba|")), `identity uses core: ${keys}`);

  const packed = packPerson(prueba);
  ok(packed.aliases.includes("maria de la prueba"), "alias indexes folded display");
  ok(packed.compactAliases.includes("delaprueba"), "compact indexed");
  ok(!packed.firsts.includes("pedro"), "does not invent a given name");

  ok(!matchedAlias(prueba, "prueba"), "no via when the printed name already contains the query");
  ok(!matchedAlias(prueba, "maria de la prueba"), "no via when query is the printed name");
  ok(matchedAlias(prueba, "delaprueba"), "via when the compact particle form is typed");
  ok(matchedAlias(two, "muestra ejemplo"), "via on apellido swap");

  return { ok: true, tests: n };
}
