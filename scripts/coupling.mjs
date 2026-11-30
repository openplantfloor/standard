// Coupling: a placement's services against the interfaces of the configurations placed on it.
//
// A configuration's interfaces are its connection plate: what it draws (ingress), returns (egress) or exchanges
// (bidirectional) across its boundary. A placement's services are what its site supplies to the equipment placed on
// it and receives from it, and who supplies each. This reads both and names every interface the site cannot meet.
//
//   electrical            voltage, phases and frequency equal; apparent power at least the sum drawn on that service
//   water, air, gas       each need's minimum pressure within the service's range; flow at least the sum drawn
//   lifting, structural   capacity at least the largest load
//   data, controls        a supply service of the class; where both state protocols, at least one in common
//   egress                every egress interface (sanitary, vent, condensate, hvac exhaust, extraction) has a receive
//                         service of its class; flow at least the sum returned, where both state flow
//
// Each rating field a service states is in its class's own vocabulary (RATING_FIELDS); a field outside it is refused.
// Units convert through the factors below, each a UN/CEFACT Recommendation 20 code; a figure in a unit not listed is
// reported, never guessed.

export const RATING_FIELDS = {
  electrical: ['voltage', 'current', 'frequency', 'apparentPower', 'phases'],
  cold_water: ['pressureMin', 'pressureMax', 'temperatureMax', 'flow'],
  hot_water: ['pressureMin', 'pressureMax', 'temperatureMax', 'flow'],
  fire_suppression: ['pressureMin', 'pressureMax', 'flow'],
  compressed_air: ['pressureMin', 'pressureMax', 'flow'],
  gas: ['pressureMin', 'pressureMax', 'flow', 'gas'],
  process_gas: ['pressureMin', 'pressureMax', 'flow', 'gas'],
  sanitary: ['size', 'flow'],
  vent: ['size', 'flow'],
  condensate: ['size', 'flow'],
  hvac_supply: ['size', 'flow', 'temperatureMax'],
  hvac_return: ['size', 'flow'],
  hvac_exhaust: ['size', 'flow'],
  extraction: ['size', 'flow'],
  structural: ['capacity'],
  lifting: ['capacity'],
  data: [],
  controls: [],
};

export const EGRESS_CLASSES = new Set(['sanitary', 'vent', 'condensate', 'hvac_exhaust', 'extraction']);
const FLUID = new Set(['cold_water', 'hot_water', 'fire_suppression', 'compressed_air', 'gas', 'process_gas']);
const LOAD = new Set(['structural', 'lifting']);
const SIGNAL = new Set(['data', 'controls']);

const PRESSURE_PA = { PAL: 1, KPA: 1e3, MPA: 1e6, BAR: 1e5, MBR: 100, PS: 6894.757293168 };
const VOLUME_L = { LTR: 1, MTQ: 1000, FTQ: 28.316846592, GLL: 3.785411784, DMQ: 1, CMQ: 0.001 };
const TIME_MIN = { SEC: 1 / 60, MIN: 1, HUR: 60, DAY: 1440 };
const MASS_KG = { KGM: 1, TNE: 1000, LBR: 0.45359237, STN: 907.18474 };
const POWER_KVA = { KVA: 1, MVA: 1000, D46: 0.001 }; // D46 volt-ampere
const VOLT = { VLT: 1, KVT: 1000 };
const HZ = { HTZ: 1 };

const conv = (q, table) => (q && typeof q === 'object' && table[q.uom] !== undefined ? q.value * table[q.uom] : undefined);
const flowLpm = (r) => (r && typeof r === 'object' && VOLUME_L[r.numerator] !== undefined && TIME_MIN[r.denominator] !== undefined ? (r.value * VOLUME_L[r.numerator]) / TIME_MIN[r.denominator] : undefined);
const fmt = (v, u) => (v === undefined ? 'not stated' : `${Math.round(v * 1000) / 1000} ${u}`);

/** Rating fields a service or interface states outside its class's vocabulary. */
export function vocabularyProblems(item, where) {
  const allowed = RATING_FIELDS[item.class];
  if (!allowed) return [`${where}: class ${item.class} has no rating vocabulary`];
  return Object.keys(item.rating || {}).filter((k) => !allowed.includes(k)).map((k) => `${where}: rating field ${k} is not in the ${item.class} vocabulary (${allowed.join(', ') || 'none'})`);
}

/** The interfaces a configuration presents: its own, or its base's when it is a refit that states none. */
export function interfacesOf(cfgKey, configurations) {
  const c = configurations.get(cfgKey);
  if (!c) return null;
  if ((c.interfaces || []).length || !c.baseRef) return c.interfaces || [];
  return configurations.get(c.baseRef)?.interfaces || [];
}

/**
 * Findings for one placement. configurations: Map "id@version" -> configuration; equipment: Map equipmentId -> record.
 * A placed equipmentRef resolves to a configuration directly ("id@version") or through a unit's definitionRef.
 * Each finding: { placement, pod, interface, class, need, available, supplier, problem }.
 */
export function couplingFindings(placement, configurations, equipment) {
  const out = [];
  const pid = placement.placementId;
  const services = placement.services || [];
  for (const s of services) for (const p of vocabularyProblems(s, `${pid} service ${s.id}`)) out.push({ placement: pid, pod: null, interface: s.id, class: s.class, need: null, available: null, supplier: s.supplier || null, problem: p });
  const needs = [];
  for (const placed of placement.placed || []) {
    let key = configurations.has(placed.equipmentRef) ? placed.equipmentRef : equipment.get(placed.equipmentRef)?.definitionRef;
    const ifaces = key ? interfacesOf(key, configurations) : null;
    if (!ifaces) continue; // a machine placed on its own carries utilities, not a connection plate
    for (const i of ifaces) if (i.required !== false) needs.push({ pod: key, i });
  }
  const supply = (cls) => services.filter((s) => s.class === cls && s.direction === 'supply');
  const receive = (cls) => services.filter((s) => s.class === cls && s.direction === 'receive');
  const finding = (n, need, available, supplier, problem) => out.push({ placement: pid, pod: n.pod, interface: n.i.id, class: n.i.class, need, available, supplier, problem });

  // Sum what each class draws across everything placed, then test each need against the services of its class.
  const sums = new Map();
  for (const n of needs) {
    const k = n.i.class;
    const r = n.i.rating || {};
    const a = sums.get(k) || { kva: 0, lpm: 0 };
    a.kva += conv(r.apparentPower, POWER_KVA) || 0;
    a.lpm += flowLpm(r.flow) || 0;
    sums.set(k, a);
  }
  for (const n of needs) {
    const { i } = n; const r = i.rating || {}; const cls = i.class;
    if (EGRESS_CLASSES.has(cls) || i.direction === 'egress') {
      const rs = receive(cls);
      if (!rs.length) { finding(n, `${cls} egress`, 'none', null, `${n.pod} ${i.id}: ${cls} egress has nowhere to go -- no receive service of the class`); continue; }
      const cap = rs.reduce((t, s) => t + (flowLpm(s.rating?.flow) || 0), 0); const draw = sums.get(cls).lpm;
      if (draw && cap && draw > cap) finding(n, fmt(draw, 'L/min'), fmt(cap, 'L/min'), rs.map((s) => s.supplier).join(', '), `${n.pod} ${i.id}: returns ${fmt(draw, 'L/min')} of ${cls}; the site receives ${fmt(cap, 'L/min')}`);
      continue;
    }
    const ss = supply(cls);
    if (!ss.length) { finding(n, cls, 'none', null, `${n.pod} ${i.id}: no ${cls} service supplies it`); continue; }
    const s = ss[0]; const sr = s.rating || {};
    if (cls === 'electrical') {
      const v = conv(r.voltage, VOLT), sv = conv(sr.voltage, VOLT);
      if (v !== sv) finding(n, fmt(v, 'V'), fmt(sv, 'V'), s.supplier, `${n.pod} ${i.id}: needs ${fmt(v, 'V')}; the site supplies ${fmt(sv, 'V')}`);
      if (r.phases !== undefined && r.phases !== sr.phases) finding(n, `${r.phases}-phase`, `${sr.phases ?? 'not stated'}-phase`, s.supplier, `${n.pod} ${i.id}: needs ${r.phases}-phase; the site supplies ${sr.phases ?? 'not stated'}-phase`);
      const f = conv(r.frequency, HZ), sf = conv(sr.frequency, HZ);
      if (f !== undefined && f !== sf) finding(n, fmt(f, 'Hz'), fmt(sf, 'Hz'), s.supplier, `${n.pod} ${i.id}: needs ${fmt(f, 'Hz')}; the site supplies ${fmt(sf, 'Hz')}`);
      const draw = sums.get(cls).kva, cap = conv(sr.apparentPower, POWER_KVA);
      if (draw && (cap === undefined || draw > cap)) finding(n, fmt(draw, 'kVA'), fmt(cap, 'kVA'), s.supplier, `${n.pod} ${i.id}: everything placed draws ${fmt(draw, 'kVA')}; the site supplies ${fmt(cap, 'kVA')}`);
    } else if (FLUID.has(cls)) {
      const need = conv(r.pressureMin, PRESSURE_PA), lo = conv(sr.pressureMin, PRESSURE_PA), hi = conv(sr.pressureMax, PRESSURE_PA);
      if (need !== undefined && ((hi !== undefined && need > hi) || (lo === undefined && hi === undefined))) finding(n, fmt(need / 1e5, 'bar'), `${fmt(lo === undefined ? undefined : lo / 1e5, 'bar')} to ${fmt(hi === undefined ? undefined : hi / 1e5, 'bar')}`, s.supplier, `${n.pod} ${i.id}: needs ${fmt(need / 1e5, 'bar')}; the site's ${cls} holds ${fmt(lo === undefined ? undefined : lo / 1e5, 'bar')} to ${fmt(hi === undefined ? undefined : hi / 1e5, 'bar')}`);
      const draw = sums.get(cls).lpm, cap = flowLpm(sr.flow);
      if (draw && (cap === undefined || draw > cap)) finding(n, fmt(draw, 'L/min'), fmt(cap, 'L/min'), s.supplier, `${n.pod} ${i.id}: everything placed draws ${fmt(draw, 'L/min')} of ${cls}; the site supplies ${fmt(cap, 'L/min')}`);
    } else if (LOAD.has(cls)) {
      const load = conv(r.capacity, MASS_KG), cap = conv(sr.capacity, MASS_KG);
      if (load !== undefined && (cap === undefined || load > cap)) finding(n, fmt(load, 'kg'), fmt(cap, 'kg'), s.supplier, `${n.pod} ${i.id}: needs ${fmt(load, 'kg')} of ${cls}; the site's carries ${fmt(cap, 'kg')}`);
    } else if (SIGNAL.has(cls)) {
      const a = i.protocols || [], b = s.protocols || [];
      if (a.length && b.length && !a.some((p) => b.includes(p))) finding(n, a.join(', '), b.join(', '), s.supplier, `${n.pod} ${i.id}: speaks ${a.join(', ')}; the site's ${cls} offers ${b.join(', ')}`);
    }
  }
  const seen = new Set();
  return out.filter((f) => (seen.has(f.problem) ? false : seen.add(f.problem)));
}
