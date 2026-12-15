// The admission rule job-order states, applied to one conformance case: an order is admissible when every band lies
// inside its release's limits and every part dimension lies inside the named equipment's process inputs and work
// envelope. A band that carries limitRef is held to that one limit; a band without one joins limits by common's join
// rule (propertyUri, else name) and is refused as ambiguous where it joins limits on several targets. Dimensions and
// inputs join by the same join rule. A refusal names its cause and its subject.
//
// A case states the release's limits as the limit record states them: each { recordId, target: { occurrenceId, and
// propertyUri or bend }, name (optional), uom, min, max, definedAsLimit (optional) }. A limit whose definedAsLimit is
// false is a deviation from the nominal: it is rendered as absolute bounds, the nominal plus its min and the nominal
// plus its max, summed in decimal, where the nominal is the definition's value at the limit's target -- a parameter's
// from definition.dimensions (by occurrence and propertyUri), a bend field's from definition.bends ({ occurrence,
// index, field, value }). A deviation whose target the definition states no nominal for is refused
// (limit-has-no-nominal), never computed against a default. Any other limit is read as its own bounds.
//
// A dimension or bend field as read may carry the range its definition's type states for it (an Open Assemblies
// assembly-record range: lower, upper, increment, each a quantity): the value read lies within it, or the order is
// refused (value-outside-range), whatever the equipment. A dimension as read may name the part record of its part line
// (part); the definition's parts, as read, are the parts its dimensions name. An operation that names a material that
// is one of the definition's parts holds only the dimensions of the parts it names, and those with no part, to its
// equipment's inputs and work envelope. An operation that names no materials, or none that is a part of the
// definition, holds every dimension. A range figure that cannot be read in its value's unit refuses the value, bound
// 'unit'.

// Lengths in millimetres per UN/CEFACT Recommendation 20 code; the work envelope's figures are in millimetres (MMT).
export const MM = { MMT: 1, CMT: 10, DMT: 100, MTR: 1000, INH: 25.4, FOT: 304.8, YRD: 914.4 };

// Which envelope figure a part dimension meets.
export const ENVELOPE = {
  length: ['lengthMm'],
  width: ['widthMm'],
  height: ['heightMm'],
  'outer-diameter': ['diameterMinMm', 'diameterMaxMm'],
};

/** common's join rule: same property when both URIs are equal; different when both differ; else by name. */
export const joins = (a, b) => (a.propertyUri && b.propertyUri ? a.propertyUri === b.propertyUri : a.name === b.name);

/** A limit as the join rule reads it: its target's propertyUri, and its name where the case states one. */
const asParameter = (l) => ({ name: l.name, propertyUri: l.target?.propertyUri });

/** Two limit targets are the same target: one occurrence, and one property or one bend field. */
const sameTarget = (a = {}, b = {}) => a.occurrenceId === b.occurrenceId
  && (a.propertyUri ?? null) === (b.propertyUri ?? null)
  && (a.bend?.index ?? null) === (b.bend?.index ?? null) && (a.bend?.field ?? null) === (b.bend?.field ?? null);

const key = (p) => (p.propertyUri ? `${p.name} (${p.propertyUri})` : `${p.name} (no propertyUri)`);

/** A figure in another unit's terms, or undefined when the two units are not both lengths and differ. */
const convert = (value, from, to) => {
  if (from === to) return value;
  if (MM[from] === undefined || MM[to] === undefined) return undefined;
  return (value * MM[from]) / MM[to];
};

/**
 * The name of a band rendered from a limit, from the limit's target alone: <occurrenceId>#<propertyUri> for a
 * parameter, <occurrenceId>#bends/<index>/<field> for a bend, the index its position in the bend list, 1 for the first.
 */
export const bandName = (target = {}) => (target.bend
  ? `${target.occurrenceId}#bends/${target.bend.index}/${target.bend.field}`
  : `${target.occurrenceId}#${target.propertyUri}`);

/** The decimal places a figure is written with. */
const places = (n) => {
  const [m, e] = String(n).toLowerCase().split('e');
  return Math.max(0, (m.split('.')[1] || '').length - Number(e || 0));
};

/** a + b summed in decimal on the figures as written, so 0.428 + -0.001 is 0.427, never a binary remainder. */
export const decimalSum = (a, b) => {
  const p = Math.max(places(a), places(b));
  return (Math.round(a * 10 ** p) + Math.round(b * 10 ** p)) / 10 ** p;
};

/** The nominal at a limit's target as the definition states it ({ value, uom }), or undefined when it states none. */
export function nominalOf(definition, target = {}) {
  if (target.bend) {
    const b = (definition?.bends || []).find((x) => x.occurrence === target.occurrenceId && x.index === target.bend.index && x.field === target.bend.field);
    return b?.value;
  }
  const d = (definition?.dimensions || []).find((x) => x.occurrence === target.occurrenceId && x.propertyUri !== undefined && x.propertyUri === target.propertyUri);
  return d?.value;
}

/**
 * A limit as absolute bounds: a deviation (definedAsLimit false) rendered on its nominal, in the nominal's unit; a
 * one-sided deviation renders one bound. Any other limit is its own bounds. undefined when a deviation has no nominal.
 */
export function rendered(limit, definition) {
  if (limit.definedAsLimit !== false) return limit;
  const nominal = nominalOf(definition, limit.target);
  if (!nominal || typeof nominal.value !== 'number') return undefined;
  const out = { ...limit, uom: nominal.uom };
  for (const bound of ['min', 'max']) {
    if (limit[bound] === undefined) continue;
    const d = convert(limit[bound], limit.uom, nominal.uom);
    // A deviation in a unit its nominal cannot be read in renders nothing for that bound, and is named, never skipped.
    if (d === undefined) out.unrendered = [...(out.unrendered || []), bound];
    else out[bound] = decimalSum(nominal.value, d);
  }
  return out;
}

/** a figure as a whole number of units of the given decimal places, on the figure as written. */
const scaled = (n, p) => Math.round(n * 10 ** p);

/**
 * Which bound of a range a value read lies outside ('lower', 'upper' or 'increment'), or null when it lies within;
 * 'unit' when a figure of the range cannot be read in the value's unit. Bounds are inclusive and an absent bound is
 * open; an increment counts from lower in whole steps, computed in decimal on the figures as written.
 */
export function outsideRange(value, range = {}) {
  const fig = {};
  for (const k of ['lower', 'upper', 'increment']) {
    if (!range[k]) continue;
    const v = convert(range[k].value, range[k].uom, value.uom);
    if (v === undefined) return 'unit';
    fig[k] = v;
  }
  if (fig.lower !== undefined && value.value < fig.lower) return 'lower';
  if (fig.upper !== undefined && value.value > fig.upper) return 'upper';
  if (fig.increment !== undefined && fig.lower !== undefined) {
    const p = Math.max(places(value.value), places(fig.lower), places(fig.increment));
    const step = scaled(fig.increment, p);
    if (step > 0 && (scaled(value.value, p) - scaled(fig.lower, p)) % step !== 0) return 'increment';
  }
  return null;
}

/** { admitted: boolean, refusals: [{ cause, operation, subject }], heldTo: [{ operation, parameter, target }] } for one case. */
export function admit({ order, definition, limits = [], equipment = [] }) {
  const refusals = [];
  const heldTo = [];
  const refuse = (cause, operation, subject, message) => refusals.push({ cause, operation, subject, message });
  const byId = new Map(equipment.map((e) => [e.equipmentId, e]));

  // The part dimensions are read from the definition at the version the order names, never from the order.
  if (order.definition && (definition?.recordId !== order.definition.recordId || definition?.version !== order.definition.version)) {
    refuse('definition-not-read', 0, { recordId: order.definition.recordId, version: order.definition.version }, `the definition read (${definition?.recordId}@${definition?.version}) is not the one the order names (${order.definition.recordId}@${order.definition.version})`);
  }

  // 0. Every value read lies within the range its definition's type states for it.
  for (const dim of definition?.dimensions || []) {
    if (!dim.range) continue;
    const bound = outsideRange(dim.value, dim.range);
    if (bound) refuse('value-outside-range', 0, { occurrence: dim.occurrence ?? null, propertyUri: dim.propertyUri ?? null, bound }, `${dim.occurrence ? `occurrence ${dim.occurrence}'s ` : ''}${key(dim)} ${dim.value.value} ${dim.value.uom} lies outside its range (${bound === 'unit' ? 'a figure in a unit its value cannot be read in' : `${bound} ${JSON.stringify(dim.range[bound] || dim.range.lower)}`})`);
  }
  for (const b of definition?.bends || []) {
    if (!b.range) continue;
    const bound = outsideRange(b.value, b.range);
    if (bound) refuse('value-outside-range', 0, { occurrence: b.occurrence ?? null, bend: { index: b.index, field: b.field }, bound }, `occurrence ${b.occurrence}'s bend ${b.index} ${b.field} ${b.value.value} ${b.value.uom} lies outside its range (${bound})`);
  }

  for (const op of order.operations || []) {
    // 1. Every band lies inside the limit it joins.
    if (op.process === 'measure') {
      for (const band of op.parameters || []) {
        if (band.min === undefined && band.max === undefined) continue;
        let held;
        if (band.limitRef) {
          // A band that names its limit is held to that limit alone.
          const ref = band.limitRef;
          held = limits.filter((l) => l.recordId === ref.recordId && sameTarget(l.target, ref.target));
          const uriAgrees = !band.propertyUri || !ref.target?.propertyUri || band.propertyUri === ref.target.propertyUri;
          if (!held.length || !uriAgrees) {
            refuse('band-names-no-limit', op.sequence, { parameter: band.name, limitRef: ref }, `operation ${op.sequence}: band ${key(band)} names a limit the release does not carry (${ref.recordId} ${JSON.stringify(ref.target)})${uriAgrees ? '' : ': its propertyUri differs from the target\'s'}`);
            continue;
          }
        } else {
          // A band with no limitRef is held to the one limit it joins; joining limits on several targets is ambiguous.
          held = limits.filter((l) => joins(band, asParameter(l)));
          if (!held.length) {
            refuse('band-joins-no-limit', op.sequence, { parameter: band.name, propertyUri: band.propertyUri ?? null, limits: limits.map((l) => l.target) }, `operation ${op.sequence}: band ${key(band)} joins no limit of the release`);
            continue;
          }
          if (held.length > 1) {
            refuse('band-joins-several-limits', op.sequence, { parameter: band.name, propertyUri: band.propertyUri ?? null, targets: held.map((l) => l.target) }, `operation ${op.sequence}: band ${key(band)} carries no limitRef and joins limits on ${held.length} targets (${held.map((l) => l.target.occurrenceId).join(', ')}); it is held to none of them`);
            continue;
          }
        }
        heldTo.push({ operation: op.sequence, parameter: band.name, target: held[0].target });
        for (const stated of held) {
          const limit = rendered(stated, definition);
          if (!limit) {
            refuse('limit-has-no-nominal', op.sequence, { target: stated.target }, `operation ${op.sequence}: band ${key(band)} is held to a deviation on ${stated.target.occurrenceId} (definedAsLimit false), and the definition states no nominal at its target`);
            continue;
          }
          for (const [bound, outside] of [['min', (b, l) => b < l], ['max', (b, l) => b > l]]) {
            if (limit.unrendered?.includes(bound)) {
              refuse('band-outside-limit', op.sequence, { target: limit.target, bound }, `operation ${op.sequence}: band ${key(band)} is held to a deviation in ${stated.uom}, its nominal in ${limit.uom}`);
              continue;
            }
            if (band[bound] === undefined || limit[bound] === undefined) continue;
            const b = convert(band[bound], band.uom, limit.uom);
            if (b === undefined) refuse('band-outside-limit', op.sequence, { target: limit.target, bound }, `operation ${op.sequence}: band ${key(band)} is in ${band.uom}, the limit in ${limit.uom}`);
            else if (outside(b, limit[bound])) refuse('band-outside-limit', op.sequence, { target: limit.target, bound }, `operation ${op.sequence}: band ${key(band)} ${bound} ${band[bound]} ${band.uom} lies outside the limit on ${limit.target.occurrenceId} (${bound} ${limit[bound]} ${limit.uom}${stated === limit ? '' : ', rendered from its nominal'})`);
          }
        }
      }
    }
    // 2. Every part dimension lies inside the named equipment's inputs and its work envelope.
    if (op.equipmentRef === undefined) continue;
    const eq = byId.get(op.equipmentRef);
    if (!eq) {
      refuse('equipment-not-read', op.sequence, { equipment: op.equipmentRef }, `operation ${op.sequence}: names ${op.equipmentRef}, whose capability was not read`);
      continue;
    }
    const inputs = (eq.processes || []).flatMap((p) => p.inputs || []);
    // An operation that names its materials works those parts: where at least one names a part of the definition, only
    // the dimensions of the parts it names, and any with no part, are held. Naming none of the definition's parts (a
    // consumable alone, say) narrows nothing, and every dimension is held, as when it names no materials.
    const parts = new Set((definition?.dimensions || []).map((d) => d.part).filter((p) => p !== undefined));
    const works = (op.materials || []).map((m) => m.material).filter((m) => parts.has(m));
    const held = (definition?.dimensions || []).filter((d) => !works.length || d.part === undefined || works.includes(d.part));
    for (const dim of held) {
      const what = `${dim.occurrence ? `occurrence ${dim.occurrence}'s ` : ''}${dim.dimension} ${key(dim)} ${dim.value.value} ${dim.value.uom}`;
      for (const input of inputs.filter((i) => joins(dim, i) && (i.min !== undefined || i.max !== undefined))) {
        const v = convert(dim.value.value, dim.value.uom, input.uom);
        const subject = { equipment: eq.equipmentId, input: input.name, dimension: dim.dimension, occurrence: dim.occurrence ?? null };
        if (v === undefined) refuse('dimension-outside-input', op.sequence, subject, `operation ${op.sequence}: ${what} cannot be compared with ${eq.equipmentId} input ${input.name} in ${input.uom}`);
        else if ((input.min !== undefined && v < input.min) || (input.max !== undefined && v > input.max)) refuse('dimension-outside-input', op.sequence, subject, `operation ${op.sequence}: ${what} lies outside ${eq.equipmentId} input ${input.name} (${input.min ?? ''}..${input.max ?? ''} ${input.uom})`);
      }
      const figures = ENVELOPE[dim.dimension] || [];
      const env = eq.workEnvelope || {};
      const mm = convert(dim.value.value, dim.value.uom, 'MMT');
      if (mm === undefined) continue;
      const [first, second] = figures;
      const beyond = second
        ? (env[first] !== undefined && mm < env[first] ? first : env[second] !== undefined && mm > env[second] ? second : null)
        : (env[first] !== undefined && mm > env[first] ? first : null);
      if (beyond) refuse('beyond-work-envelope', op.sequence, { equipment: eq.equipmentId, envelope: beyond, dimension: dim.dimension, occurrence: dim.occurrence ?? null }, `operation ${op.sequence}: ${eq.equipmentId} work envelope ${beyond} ${env[beyond]} does not take ${what}`);
    }
  }
  return { admitted: refusals.length === 0, refusals, heldTo };
}
