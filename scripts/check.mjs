// The gate every change to the standard passes, in CI and before a release:
// canonical formatting, $id equals the served URL, closure (no $ref leaves schemas.openplantfloor.org),
// every schema compiles under draft-07, every example and edition record validates, public text
// names only the standard and the published standards it maps, and no published version changes.
import { couplingFindings, vocabularyProblems } from './coupling.mjs';
import { admit, bandName, MM } from './admission.mjs';
import { FIXTURES, ORDERS, calls, generated, mappingProblems, orderParameters, readFixture, toB2mml } from './isa95.mjs';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { BASE, DRAFT7, ROOT, canonical, editionFiles, idOf, load, read, relOf, schemaFiles } from './lib.mjs';
import { publishedVersions } from './versions.mjs';

const problems = [];
const fail = (where, msg) => problems.push(`${where}: ${msg}`);
// A reference names a record by its identifier, or at one version (common definitionAtVersion): its record is recordId.
const rid = (ref) => (ref && typeof ref === 'object' ? ref.recordId : ref);

const files = schemaFiles();
const schemas = Object.fromEntries(files.map((rel) => [rel, load(rel)]));

// 1. Shape of each file.
for (const rel of files) {
  const s = schemas[rel];
  if (read(rel) !== canonical(s)) fail(rel, 'not in canonical form (2-space JSON, UTF-8, trailing newline)');
  if (s.$schema !== DRAFT7) fail(rel, `$schema must be ${DRAFT7}`);
  if (s.$id !== idOf(rel)) fail(rel, `$id must be ${idOf(rel)} (got ${s.$id})`);
  if (!/^\d+\.\d+\.\d+$/.test(s.version || '')) fail(rel, 'version must be semver');
  if (!s.title || !s.description) fail(rel, 'title and description are required');
}

// 2. Closure: every $ref is local or names a schema in this repo, and its fragment resolves.
const pointer = (doc, frag) => {
  let node = doc;
  for (const raw of frag.replace(/^\//, '').split('/').filter(Boolean)) {
    const key = decodeURIComponent(raw).replace(/~1/g, '/').replace(/~0/g, '~');
    if (node == null || !(key in node)) return undefined;
    node = node[key];
  }
  return node;
};
const walk = (node, visit, path = []) => {
  if (Array.isArray(node)) node.forEach((v, i) => walk(v, visit, [...path, i]));
  else if (node && typeof node === 'object') {
    visit(node, path);
    for (const [k, v] of Object.entries(node)) walk(v, visit, [...path, k]);
  }
};
for (const rel of files) {
  walk(schemas[rel], (node) => {
    if (typeof node.$ref !== 'string') return;
    const [base, frag = ''] = node.$ref.split('#');
    const target = base === '' ? rel : relOf(base);
    if (target === null) return fail(rel, `$ref leaves ${BASE}: ${node.$ref}`);
    if (!schemas[target]) return fail(rel, `$ref names no schema in this repo: ${node.$ref}`);
    if (frag && pointer(schemas[target], frag) === undefined) fail(rel, `$ref fragment does not resolve: ${node.$ref}`);
  });
}

// 3. Every schema compiles, with every other schema registered under its $id.
const ajv = new Ajv({ strict: false, allErrors: true });
addFormats(ajv);
for (const rel of files) ajv.addSchema(schemas[rel]);
const uncompiled = new Set();
for (const rel of files) {
  try {
    ajv.getSchema(idOf(rel));
  } catch (e) {
    uncompiled.add(rel);
    fail(rel, `does not compile: ${e.message}`);
  }
}

// 4. Examples and edition records: each is listed in examples/manifest.json against the schema it shows, and validates.
const manifest = load('examples/manifest.json').examples;
// examples/conformance/ holds conformance cases, each read by its own rule below, not one record of one schema.
const CONFORMANCE = join(ROOT, 'examples', 'conformance');
const exampleFiles = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const full = join(dir, n);
    if (full === CONFORMANCE) return [];
    return statSync(full).isDirectory() ? exampleFiles(full) : n.endsWith('.json') && n !== 'manifest.json' ? [relative(ROOT, full).split(sep).join('/')] : [];
  });
const listed = new Set(manifest.map((e) => e.example));
for (const ex of exampleFiles(join(ROOT, 'examples'))) if (!listed.has(ex)) fail(ex, 'not listed in examples/manifest.json');
for (const ed of editionFiles()) if (!listed.has(ed)) fail(ed, 'an edition record must be listed in examples/manifest.json against its schema');
for (const { example, schema } of manifest) {
  if (!existsSync(join(ROOT, example))) { fail(example, 'listed in the manifest but missing'); continue; }
  if (!schemas[schema]) { fail(example, `manifest names no schema ${schema}`); continue; }
  if (uncompiled.has(schema)) continue;
  const instance = load(example);
  if (read(example) !== canonical(instance)) fail(example, 'not in canonical form (2-space JSON, UTF-8, trailing newline)');
  if (instance.$schema !== idOf(schema)) fail(example, `$schema must be ${idOf(schema)}`);
  if (example.startsWith('editions/') && instance.$id !== idOf(example)) fail(example, `$id must be ${idOf(example)}`);
  const v = ajv.getSchema(idOf(schema));
  if (v && !v(instance)) fail(example, `fails ${schema}: ${ajv.errorsText(v.errors)}`);
}

// 4b. Classification and units hold: every process but other has exactly one DIN 8580 group, and the
// standard refuses what it is meant to refuse (a unit symbol in place of a UN/CEFACT code, a range with
// no unit, a process given another group).
const common = schemas['standard/common.schema.json'];
if (common && !uncompiled.has('standard/common.schema.json')) {
  const rules = common.definitions.classifiedProcess.allOf.map((r) => r.if.properties.process.const);
  for (const p of common.definitions.process.enum) {
    const n = rules.filter((r) => r === p).length;
    if (p === 'other' ? n !== 0 : n !== 1) fail('standard/common.schema.json', `process ${p} has ${n} DIN 8580 group rule(s)`);
  }
  const EF001438 = 'https://identifier.buildingsmart.org/uri/etim/etim/10.1/prop/EF001438';
  const def = (name) => ajv.getSchema(`${idOf('standard/common.schema.json')}#/definitions/${name}`);
  const must = [
    ['parameter', { name: 'thickness', max: 3, uom: 'MMT' }, true],
    ['parameter', { name: 'thickness', max: 3, uom: 'mm' }, false],
    ['parameter', { name: 'thickness', max: 3 }, false],
    ['parameter', { name: 'material', values: ['mild-steel'] }, true],
    ['parameter', { name: 'rod-length', propertyUri: 'https://identifier.buildingsmart.org/uri/etim/etim/10.1/prop/EF001438', min: 427, max: 429, uom: 'MMT' }, true],
    ['parameter', { name: 'rod-length', propertyUri: 'EF001438', min: 427, max: 429, uom: 'MMT' }, false],
    ['parameter', { name: 'channel-length', propertyUri: EF001438, limitRef: { recordId: 'shop-1:limits:trapeze-003:r2', target: { occurrenceId: 'c1', propertyUri: EF001438 } }, min: 200, max: 600, uom: 'MMT' }, true],
    ['parameter', { name: 'bend-1-angle', limitRef: { recordId: 'shop-1:limits:trapeze-003:r2', target: { occurrenceId: 'r1', bend: { index: 1, field: 'angle' } } }, min: 89, max: 91, uom: 'DD' }, true],
    ['limitRef', { recordId: 'shop-1:limits:trapeze-003:r2', target: { occurrenceId: 'c1', propertyUri: EF001438, bend: { index: 1, field: 'angle' } } }, false],
    ['limitRef', { recordId: 'shop-1:limits:trapeze-003:r2', target: { occurrenceId: 'c1' } }, false],
    ['limitRef', { recordId: 'shop-1:limits:trapeze-003:r2', target: { propertyUri: EF001438 } }, false],
    ['limitRef', { target: { occurrenceId: 'c1', propertyUri: EF001438 } }, false],
    ['limitRef', { recordId: 'shop-1:limits:trapeze-003:r2', target: { occurrenceId: 'r1', bend: { index: 0, field: 'angle' } } }, false],
    ['limitRef', { recordId: 'shop-1:limits:trapeze-003:r2', target: { occurrenceId: 'c1', propertyUri: EF001438, name: 'channel-length' } }, false],
    ['classifiedProcess', { process: 'laser-cut', processGroup: 'separating' }, true],
    ['classifiedProcess', { process: 'laser-cut', processGroup: 'forming' }, false],
    ['automationLevel', { mechanical: 8, scale: 'frohm-2008' }, false],
  ];
  const ec = ajv.getSchema(idOf('standard/equipment-capability.schema.json'));
  const machine = (axes) => ({ $schema: idOf('standard/equipment-capability.schema.json'), equipmentId: 'shop-1:robot-01', name: 'Robot cell', processes: [{ process: 'weld-robotic', processGroup: 'joining' }], axes });
  if (ec) {
    if (!ec(machine({ machineAxes: 6, externalAxes: [{ kind: 'linear-track', travel: { value: 6000, uom: 'MMT' }, coordinated: true }] }))) fail('standard/equipment-capability.schema.json', 'refuses a 6-axis arm on a track');
    if (!ec(machine({ machineAxes: 7 }))) fail('standard/equipment-capability.schema.json', 'refuses a 7-joint arm');
    if (ec(machine(7))) fail('standard/equipment-capability.schema.json', 'accepts a bare axis count (0.3.0 form)');
  }
  must.push(
    ['meter', { meterId: 'shop-1:main', protocol: 'green-button', dataItem: 'UsagePoint', scope: 'facility' }, true],
    ['meter', { meterId: 'shop-1:main', dataItem: 'UsagePoint', scope: 'facility' }, false],
  );
  for (const [name, doc, ok] of must) {
    const v = def(name);
    if (v && v(doc) !== ok) fail('standard/common.schema.json', `${name} ${ok ? 'refuses' : 'accepts'} ${JSON.stringify(doc)}`);
  }
}

// 4c. An energy interval ends after it starts, in every example.
for (const { example } of manifest) {
  if (!existsSync(join(ROOT, example))) continue;
  walk(load(example), (node) => {
    const iv = node.interval;
    if (iv && typeof iv.start === 'string' && typeof iv.end === 'string' && Date.parse(iv.end) <= Date.parse(iv.start)) fail(example, `an interval ends (${iv.end}) before it starts (${iv.start})`);
  });
}

// 4d. No new unit lives in a property name: a figure is a quantity, measure or rate with a UN/CEFACT code. The
// unit-suffixed properties of 0.x records are kept, listed here, and no other is added.
const LEGACY_UNIT_NAMES = new Set(['powerKw', 'forceKn', 'lengthMm', 'widthMm', 'heightMm', 'diameterMinMm', 'diameterMaxMm', 'weightKg', 'clearanceMm', 'electricalKva', 'voltageV', 'frequencyHz', 'pressureBar', 'flowLpm', 'thicknessMinMm', 'thicknessMaxMm']);
const UNIT_SUFFIX = /[a-z](Mm|Cm|M|Kg|G|Kw|W|Kn|N|Bar|Pa|Lpm|Kva|V|Hz|Rpm|Deg|Sec|S|Min|H|Pct)$/;
for (const rel of files) {
  walk(schemas[rel], (node, path) => {
    if (!node.properties || typeof node.properties !== 'object') return;
    for (const name of Object.keys(node.properties)) {
      if (UNIT_SUFFIX.test(name) && !LEGACY_UNIT_NAMES.has(name)) fail(rel, `/${[...path, 'properties', name].join('/')} carries a unit in its name; state the figure as a quantity, measure or rate`);
    }
  });
}

// 4e. An extension applies to the processes it names: a record carries one only when it performs one of them.
const extensionSchemas = Object.fromEntries(files.filter((rel) => rel.startsWith('standard/extensions/')).map((rel) => [rel.slice('standard/extensions/'.length, -'.schema.json'.length), schemas[rel]]));
const baseline = schemas['standard/equipment-capability.schema.json'];
const extensionKeys = baseline ? Object.entries(baseline.properties.extensions?.properties || {}).map(([k, v]) => [k, v.$ref.slice((BASE + 'standard/extensions/').length, -'.schema.json'.length)]) : [];
for (const [, name] of extensionKeys) {
  const s = extensionSchemas[name];
  if (!s) fail('standard/equipment-capability.schema.json', `extensions names ${name}, which has no schema`);
  else if (!Array.isArray(s.appliesTo) || !s.appliesTo.length) fail(`standard/extensions/${name}.schema.json`, 'names no processes it applies to (appliesTo)');
  else for (const p of s.appliesTo) if (!common.definitions.process.enum.includes(p)) fail(`standard/extensions/${name}.schema.json`, `appliesTo names ${p}, which is not a process`);
}
for (const name of Object.keys(extensionSchemas)) if (!extensionKeys.some(([, n]) => n === name)) fail(`standard/extensions/${name}.schema.json`, 'is not named by the baseline\'s extensions');
for (const { example, schema } of manifest) {
  if (schema !== 'standard/equipment-capability.schema.json' || !existsSync(join(ROOT, example))) continue;
  const rec = load(example);
  const performs = new Set((rec.processes || []).map((p) => p.process));
  for (const key of Object.keys(rec.extensions || {})) {
    const name = Object.fromEntries(extensionKeys)[key];
    const applies = extensionSchemas[name]?.appliesTo || [];
    if (!applies.some((p) => performs.has(p))) fail(example, `carries the ${key} extension but performs none of ${applies.join(', ')}`);
  }
}
{
  const def = (name) => ajv.getSchema(`${idOf('standard/common.schema.json')}#/definitions/${name}`);
  const cases = [
    ['accuracy', { characteristic: 'pose-repeatability', value: 0.04, uom: 'MMT', standard: { identifier: 'ISO 9283:1998' } }, true],
    ['accuracy', { characteristic: 'pose-repeatability', value: 0.04, uom: 'MMT' }, false],
    ['measure', { min: 0.5, max: 3, uom: 'MMT' }, true],
    ['measure', { uom: 'MMT' }, false],
    ['classification', { system: 'eclass', systemVersion: '16.0', classId: '36-63-07-01' }, true],
    ['classification', { system: 'eclass', classId: '36-63-07-01' }, false],
    ['rate', { value: 2.5, numerator: 'MTQ', denominator: 'MIN' }, true],
  ];
  for (const [name, doc, ok] of cases) {
    const v = def(name);
    if (v && v(doc) !== ok) fail('standard/common.schema.json', `${name} ${ok ? 'refuses' : 'accepts'} ${JSON.stringify(doc)}`);
  }
}

// 4f. Every edition a record or schema links to is an edition record in this repository.
const editionIds = new Set(editionFiles().map((rel) => idOf(rel)));
for (const rel of [...files, ...manifest.map((e) => e.example)]) {
  if (!existsSync(join(ROOT, rel))) continue;
  walk(load(rel), (node, path) => {
    if (typeof node.edition === 'string' && node.edition.startsWith(BASE + 'editions/') && !editionIds.has(node.edition)) fail(rel, `/${path.join('/')}/edition names ${node.edition}, which is not an edition record`);
  });
}

// 4g. Simulations, KPIs and comparisons hold together across records: a run names a study and KPIs that exist, a KPI
// value lies in its definition's range, a comparison's sides are in the metric's unit and its ratio is reference over
// simulated. Each rule is proven on a seeded defect.
{
  const of = (schema) => manifest.filter((e) => e.schema === schema && existsSync(join(ROOT, e.example))).map((e) => ({ rel: e.example, doc: load(e.example) }));
  const kpis = new Map(of('standard/kpi-definition.schema.json').map(({ doc }) => [doc.kpiId, doc]));
  const studies = new Set(of('standard/simulation-study.schema.json').map(({ doc }) => doc.studyId));
  const runProblems = (doc) => {
    const out = [];
    if (!studies.has(rid(doc.studyRef))) out.push(`names study ${rid(doc.studyRef)}, which is not a simulation-study`);
    for (const o of doc.outputs || []) if (!kpis.has(o.kpiRef)) out.push(`reports ${o.kpiRef}, which is not a kpi-definition`);
    for (const o of doc.outputs || []) if (o.interval && !(o.interval.low <= o.value && o.value <= o.interval.high)) out.push(`reports ${o.kpiRef} ${o.value} outside its interval`);
    return out;
  };
  const valueProblems = (doc) => {
    const k = kpis.get(doc.kpiRef);
    if (!k) return [`is a value of ${doc.kpiRef}, which is not a kpi-definition`];
    const r = k.range || {};
    if ((r.min !== undefined && doc.value < r.min) || (r.max !== undefined && doc.value > r.max)) return [`value ${doc.value} lies outside ${doc.kpiRef}'s range`];
    if (doc.uom && doc.uom !== k.unit) return [`is in ${doc.uom}, ${doc.kpiRef} is in ${k.unit}`];
    return [];
  };
  const comparisonProblems = (doc) => {
    const out = [];
    const u = doc.metric?.uom;
    for (const side of [doc.simulated, ...(doc.references || [])]) if (u && side?.uom && side.uom !== u) out.push(`a side is in ${side.uom}, the metric in ${u}`);
    const ref0 = (doc.references || [])[0];
    if (typeof doc.ratio === 'number' && ref0 && doc.simulated?.value) {
      const want = ref0.value / doc.simulated.value;
      if (Math.abs(want - doc.ratio) > 0.0015 * Math.max(1, want)) out.push(`ratio ${doc.ratio} is not reference over simulated (${want.toFixed(3)})`);
    }
    return out;
  };
  for (const { rel, doc } of of('standard/simulation-run.schema.json')) for (const p of runProblems(doc)) fail(rel, p);
  for (const { rel, doc } of of('standard/kpi-value.schema.json')) for (const p of valueProblems(doc)) fail(rel, p);
  for (const { rel, doc } of of('standard/comparison.schema.json')) for (const p of comparisonProblems(doc)) fail(rel, p);
  const run = of('standard/simulation-run.schema.json')[0]?.doc;
  const val = of('standard/kpi-value.schema.json')[0]?.doc;
  const cmp = of('standard/comparison.schema.json')[0]?.doc;
  const seeded = [
    ['a run naming no study', run && runProblems({ ...run, studyRef: 'nowhere:study' })],
    ['a run reporting an undefined KPI', run && runProblems({ ...run, outputs: [{ ...run.outputs[0], kpiRef: 'nowhere:kpi' }] })],
    ['a KPI value outside its range', val && valueProblems({ ...val, value: 1.4 })],
    ['a comparison side in another unit', cmp && comparisonProblems({ ...cmp, references: [{ ...cmp.references[0], uom: 'MIN' }] })],
    ['a ratio that is not reference over simulated', cmp && comparisonProblems({ ...cmp, ratio: 2 })],
  ];
  for (const [what, problems] of seeded) if (problems && !problems.length) fail('scripts/check.mjs', `accepts ${what}`);
  const def = (name) => ajv.getSchema(`${idOf('standard/common.schema.json')}#/definitions/${name}`);
  for (const [name, doc, ok] of [['evidence', 'simulated', true], ['maturity', 'concept', true], ['maturity', 'guessed', false], ['fraction', 1.2, false]]) {
    const v = def(name);
    if (v && v(doc) !== ok) fail('standard/common.schema.json', `${name} ${ok ? 'refuses' : 'accepts'} ${JSON.stringify(doc)}`);
  }
  const cellExt = ajv.getSchema(idOf('standard/extensions/cell.schema.json'));
  if (cellExt && cellExt({ members: [{ role: 'robot' }] })) fail('standard/extensions/cell.schema.json', 'accepts a member with neither a record nor a class');
}

// 4h. Physical figures hold: a machine's quantities agree with the unit-named 0.x figures it also carries.
// Proven on a seeded defect.
{
  const of = (schema) => manifest.filter((e) => e.schema === schema && existsSync(join(ROOT, e.example))).map((e) => ({ rel: e.example, doc: load(e.example) }));
  const MM = { MMT: 1, CMT: 10, MTR: 1000, INH: 25.4, FOT: 304.8 };
  const KG = { KGM: 1, TNE: 1000, LBR: 0.45359237, STN: 907.18474 };
  const physicalProblems = (doc) => {
    const out = [];
    const ph = doc.physical || {};
    const agree = (legacy, q, f, what) => {
      if (legacy === undefined || !q || f[q.uom] === undefined) return;
      if (Math.abs(q.value * f[q.uom] - legacy) > 0.005 * legacy) out.push(`${what} ${q.value} ${q.uom} disagrees with its 0.x figure ${legacy}`);
    };
    agree(ph.footprint?.lengthMm, ph.footprint?.length, MM, 'footprint length');
    agree(ph.footprint?.widthMm, ph.footprint?.width, MM, 'footprint width');
    agree(ph.heightMm, ph.height, MM, 'height');
    agree(ph.clearanceMm, ph.clearance, MM, 'clearance');
    agree(ph.weightKg, ph.mass, KG, 'mass');
    return out;
  };
  for (const { rel, doc } of of('standard/equipment-capability.schema.json')) for (const p of physicalProblems(doc)) fail(rel, p);
  const seeded = [
    ['a footprint in two forms that disagree', physicalProblems({ physical: { footprint: { lengthMm: 1000, widthMm: 500, length: { value: 2, uom: 'MTR' }, width: { value: 0.5, uom: 'MTR' } } } })],
  ];
  for (const [what, problems] of seeded) if (problems && !problems.length) fail('scripts/check.mjs', `accepts ${what}`);
  const eq = ajv.getSchema(idOf('standard/equipment-capability.schema.json'));
  if (eq && eq({ $schema: idOf('standard/equipment-capability.schema.json'), equipmentId: 'x:y', name: 'x', processes: [{ process: 'other' }], physical: { footprint: { includes: [] } } }))
    fail('standard/equipment-capability.schema.json', 'accepts a footprint with no length or width');
}

// 4i. A trace's intervals hold: each ends after it starts, a station's intervals are in order and do not overlap, and
// none ends after the horizon. A placement places each piece of equipment once. Each rule is proven on a seeded defect.
{
  const of = (schema) => manifest.filter((e) => e.schema === schema && existsSync(join(ROOT, e.example))).map((e) => ({ rel: e.example, doc: load(e.example) }));
  const traceProblems = (doc) => {
    const out = [];
    for (const st of doc.stations || []) {
      let last = -Infinity;
      for (const iv of st.intervals || []) {
        if (iv.end <= iv.start) out.push(`${st.stationRef} has an interval that ends (${iv.end}) before it starts (${iv.start})`);
        if (iv.start < last) out.push(`${st.stationRef} has an interval starting at ${iv.start}, before the previous one ends (${last})`);
        if (doc.horizon !== undefined && iv.end > doc.horizon) out.push(`${st.stationRef} has an interval ending at ${iv.end}, after the horizon ${doc.horizon}`);
        last = Math.max(last, iv.end);
      }
    }
    return out;
  };
  const placementProblems = (doc) => {
    const seen = new Set();
    const out = [];
    for (const p of doc.placed || []) {
      if (seen.has(p.equipmentRef)) out.push(`places ${p.equipmentRef} more than once`);
      seen.add(p.equipmentRef);
    }
    return out;
  };
  for (const { rel, doc } of of('standard/simulation-run-trace.schema.json')) for (const p of traceProblems(doc)) fail(rel, p);
  for (const { rel, doc } of of('standard/placement.schema.json')) for (const p of placementProblems(doc)) fail(rel, p);
  const trace = of('standard/simulation-run-trace.schema.json')[0]?.doc;
  const placement = of('standard/placement.schema.json')[0]?.doc;
  const st0 = trace?.stations[0];
  const seeded = [
    ['an interval that ends before it starts', st0 && traceProblems({ ...trace, stations: [{ ...st0, intervals: [{ state: 'busy', start: 30, end: 10 }] }] })],
    ['overlapping intervals on one station', st0 && traceProblems({ ...trace, stations: [{ ...st0, intervals: [{ state: 'busy', start: 0, end: 30 }, { state: 'blocked', start: 20, end: 40 }] }] })],
    ['an interval after the horizon', st0 && traceProblems({ ...trace, horizon: 10, stations: [{ ...st0, intervals: [{ state: 'busy', start: 0, end: 30 }] }] })],
    ['equipment placed twice', placement && placementProblems({ ...placement, placed: [placement.placed[0], placement.placed[0]] })],
  ];
  for (const [what, problems] of seeded) if (problems && !problems.length) fail('scripts/check.mjs', `accepts ${what}`);
  const pl = ajv.getSchema(idOf('standard/placement.schema.json'));
  if (pl && placement && pl({ ...placement, placed: [] })) fail('standard/placement.schema.json', 'accepts a placement naming no equipment');
}

// 4j. A line flow holds together: its stations run 1, 2, 3 ... with no gap and no repeat, a shared machine is one a
// station runs, a feed comes from a line some line flow describes and enters a station the flow has, and a repair
// time comes with a time between failures; a buffer holds at least one unit; a line laid out to a pattern names a
// line flow that is described, not itself, and has the pattern's stations. Each rule is proven on a seeded defect.
{
  const of = (schema) => manifest.filter((e) => e.schema === schema && existsSync(join(ROOT, e.example))).map((e) => ({ rel: e.example, doc: load(e.example) }));
  const flows = of('standard/line-flow.schema.json');
  const lines = new Set(flows.map(({ doc }) => rid(doc.lineRef)));
  const byFlow = new Map(flows.map(({ doc }) => [doc.flowId, doc]));
  const flowProblems = (doc) => {
    const out = [];
    const seqs = (doc.stations || []).map((s) => s.sequence);
    const sorted = [...seqs].sort((a, b) => a - b);
    if (sorted.some((n, i) => n !== i + 1)) out.push(`stations run ${seqs.join(', ')}, not 1 to ${seqs.length} with no gap or repeat`);
    const run = new Set((doc.stations || []).map((s) => rid(s.equipmentRef)));
    for (const m of doc.sharedMachines || []) if (!run.has(rid(m.equipmentRef))) out.push(`shares ${rid(m.equipmentRef)}, which no station runs`);
    for (const f of doc.feeds || []) {
      if (!lines.has(rid(f.fromLineRef))) out.push(`takes from ${rid(f.fromLineRef)}, a line no line flow describes`);
      if (f.intoStation !== undefined && !seqs.includes(f.intoStation)) out.push(`feeds station ${f.intoStation}, which the flow does not have`);
    }
    if (doc.patternRef !== undefined) {
      const pattern = doc.patternRef === doc.flowId ? undefined : byFlow.get(doc.patternRef);
      if (!pattern) out.push(`is laid out to ${doc.patternRef}, a line flow not described or the line itself`);
      else if ((pattern.stations || []).length !== seqs.length) out.push(`has ${seqs.length} stations; its pattern ${doc.patternRef} has ${(pattern.stations || []).length}`);
    }
    for (const s of doc.stations || []) {
      const r = s.reliability || {};
      if (r.meanTimeToRepair && !r.meanTimeBetweenFailures) out.push(`station ${s.sequence} states a repair time without a time between failures`);
    }
    return out;
  };
  for (const { rel, doc } of flows) for (const p of flowProblems(doc)) fail(rel, p);
  const flow = flows.find(({ doc }) => (doc.sharedMachines || []).length && (doc.stations || []).some((s) => s.reliability))?.doc;
  const fed = flows.find(({ doc }) => (doc.feeds || []).length)?.doc;
  const patterned = flows.find(({ doc }) => doc.patternRef)?.doc;
  const seeded = [
    ['a sequence with a gap', flow && flowProblems({ ...flow, stations: flow.stations.map((s, i) => ({ ...s, sequence: i === 0 ? 1 : s.sequence + 1 })) })],
    ['a sequence with a repeat', flow && flowProblems({ ...flow, stations: flow.stations.map((s) => ({ ...s, sequence: 1 })) })],
    ['a shared machine no station runs', flow && flowProblems({ ...flow, sharedMachines: [{ equipmentRef: 'shop-1:nowhere', sharedWith: ['shop-1:line-2'] }] })],
    ['a feed from a line that is not named', fed && flowProblems({ ...fed, feeds: [{ ...fed.feeds[0], fromLineRef: 'shop-1:nowhere' }] })],
    ['a repair time without a time between failures', flow && flowProblems({ ...flow, stations: flow.stations.map((s) => (s.reliability ? { ...s, reliability: { basis: s.reliability.basis, meanTimeToRepair: s.reliability.meanTimeToRepair } } : s)) })],
    ['a pattern no line flow describes', patterned && flowProblems({ ...patterned, patternRef: 'shop-1:flow:nowhere' })],
    ['a line with fewer stations than its pattern', patterned && flowProblems({ ...patterned, stations: patterned.stations.slice(0, -1) })],
  ];
  for (const [what, problems] of seeded) if (problems && !problems.length) fail('scripts/check.mjs', `accepts ${what}`);
  const lf = ajv.getSchema(idOf('standard/line-flow.schema.json'));
  if (lf && flow && lf({ ...flow, stations: [{ ...flow.stations[0], bufferAfter: 0 }] })) fail('standard/line-flow.schema.json', 'accepts a buffer of no capacity');
}

// 4l. A line's part mix holds together: a part appears once in a mix and the shares sum to no more than 1; a process
// timing that names a part is run by a station of a line flow whose mix has that part; and a simulation run reading a
// line flow with a part mix scopes each output to that line, its flow, one of its stations' equipment or a part of the
// mix. Each rule is proven on a seeded defect.
{
  const of = (schema) => manifest.filter((e) => e.schema === schema && existsSync(join(ROOT, e.example))).map((e) => ({ rel: e.example, doc: load(e.example) }));
  const flows = of('standard/line-flow.schema.json');
  const timings = of('standard/process-timing.schema.json');
  const runs = of('standard/simulation-run.schema.json');
  const mixOf = (flow) => (flow.unit && flow.unit.partMix) || [];
  const mixProblems = (flow) => {
    const out = [];
    const seen = new Set();
    for (const p of mixOf(flow)) {
      if (seen.has(rid(p.partRef))) out.push(`names ${rid(p.partRef)} twice in its part mix`);
      seen.add(rid(p.partRef));
    }
    const total = mixOf(flow).reduce((sum, p) => sum + (p.share || 0), 0);
    if (total > 1 + 1e-9) out.push(`has part mix shares summing to ${total}, over 1`);
    return out;
  };
  const timingProblems = (timing, flowDocs) => {
    if (timing.partRef === undefined) return [];
    const runsIt = flowDocs.filter((f) => (f.stations || []).some((s) => rid(s.equipmentRef) === rid(timing.equipmentRef)));
    return runsIt.some((f) => mixOf(f).some((p) => rid(p.partRef) === rid(timing.partRef)))
      ? []
      : [`times ${rid(timing.partRef)}, which no line flow running ${rid(timing.equipmentRef)} has in its part mix`];
  };
  const runProblems = (run, flowDocs) => {
    const read = new Set(((run.inputs && run.inputs.refs) || []).map(rid));
    const mixed = flowDocs.filter((f) => read.has(f.flowId) && mixOf(f).length);
    if (!mixed.length) return [];
    const allowed = new Set();
    for (const f of mixed) {
      allowed.add(rid(f.lineRef));
      allowed.add(f.flowId);
      for (const st of f.stations || []) allowed.add(rid(st.equipmentRef));
      for (const p of mixOf(f)) allowed.add(rid(p.partRef));
    }
    return (run.outputs || [])
      .filter((o) => o.scopeRef !== undefined && !allowed.has(o.scopeRef))
      .map((o) => `scopes an output to ${o.scopeRef}, neither the line it reads, its flow, a station's equipment nor a part of its mix`);
  };
  const flowDocs = flows.map(({ doc }) => doc);
  for (const { rel, doc } of flows) for (const p of mixProblems(doc)) fail(rel, p);
  for (const { rel, doc } of timings) for (const p of timingProblems(doc, flowDocs)) fail(rel, p);
  for (const { rel, doc } of runs) for (const p of runProblems(doc, flowDocs)) fail(rel, p);
  const mixed = flowDocs.find((f) => mixOf(f).length > 1);
  const perPart = timings.find(({ doc }) => doc.partRef !== undefined)?.doc;
  const run = runs.find(({ doc }) => runProblems(doc, flowDocs).length === 0 && (doc.outputs || []).some((o) => mixed && mixOf(mixed).some((p) => rid(p.partRef) === o.scopeRef)))?.doc;
  const seeded = [
    ['part mix shares summing over 1', mixed && mixProblems({ ...mixed, unit: { ...mixed.unit, partMix: mixOf(mixed).map((p) => ({ ...p, share: 0.9 })) } })],
    ['a part named twice in one mix', mixed && mixProblems({ ...mixed, unit: { ...mixed.unit, partMix: [...mixOf(mixed), { partRef: rid(mixOf(mixed)[0].partRef) }] } })],
    ['a timing for a part no line flow running its equipment makes', perPart && timingProblems({ ...perPart, partRef: 'shop-1:part:nowhere' }, flowDocs)],
    ['a run output scoped to a part outside the mix', run && runProblems({ ...run, outputs: [...run.outputs, { ...run.outputs[0], scopeRef: 'shop-1:part:nowhere' }] }, flowDocs)],
  ];
  for (const [what, problems] of seeded) {
    if (!problems) fail('scripts/check.mjs', `has no example to prove it refuses ${what}`);
    else if (!problems.length) fail('scripts/check.mjs', `accepts ${what}`);
  }
}

// 4k. Configurations and the units built to them hold together: a configuration at a version is one record; a refit's base
// is a base on record; what a configuration fits is a shared definition (an equipment record naming no serial and no
// definitionRef) at the version named; a refit draws no more power or compressed air than its base's interfaces supply
// and weighs, fitted, no more than its base's mass limit; a unit's definitionRef names a definition or a configuration
// at a version; a configuration's layout and line flows are described. Each rule is proven on a seeded defect.
{
  const of = (schema) => manifest.filter((e) => e.schema === schema && existsSync(join(ROOT, e.example))).map((e) => load(e.example));
  const KG = { KGM: 1, TNE: 1000, LBR: 0.45359237, STN: 907.18474 };
  const kg = (q) => (q ? q.value * KG[q.uom] : 0);
  const configProblems = (cfgs, equipment, flowIds, placementIds) => {
    const out = []; const cfg = new Map(); const defs = new Map();
    const isDef = (e) => !e.definitionRef && !e.identification?.serialNumber;
    for (const e of equipment) if (isDef(e) && e.version) {
      const k = `${e.equipmentId}@${e.version}`;
      if (defs.has(k) && JSON.stringify(defs.get(k)) !== JSON.stringify(e)) out.push(`${k}: two different definitions at one version`);
      defs.set(k, e);
    }
    for (const c of cfgs) {
      const k = `${c.configurationId}@${c.version}`;
      if (cfg.has(k) && JSON.stringify(cfg.get(k)) !== JSON.stringify(c)) out.push(`${k}: two different configurations at one version`);
      cfg.set(k, c);
    }
    for (const [k, c] of cfg) {
      for (const f of c.fitted || []) if (!defs.has(f.definitionRef)) out.push(`${k}: fits ${f.definitionRef}, not a shared definition at that version`);
      for (const f of c.lineFlowRefs || []) if (!flowIds.has(rid(f))) out.push(`${k}: runs ${rid(f)}, a line flow not described`);
      if (c.layoutRef && !placementIds.has(rid(c.layoutRef))) out.push(`${k}: laid out by ${rid(c.layoutRef)}, a placement not described`);
      if (!c.baseRef) continue;
      const base = cfg.get(c.baseRef);
      if (!base || base.baseRef) { out.push(`${k}: its base ${c.baseRef} is not a base on record`); continue; }
      const supply = (cls) => (base.interfaces || []).find((i) => i.class === cls)?.rating;
      const kva = supply('electrical')?.apparentPower?.value ?? 0;
      const air = supply('compressed_air')?.flow; const airLpm = air && air.numerator === 'LTR' && air.denominator === 'MIN' ? air.value : 0;
      let drawKva = 0, drawAir = 0, mass = kg(base.mass) + kg(c.mass);
      for (const f of c.fitted || []) {
        const d = defs.get(f.definitionRef); if (!d) continue; const n = f.count || 1;
        drawKva += (d.utilities?.electricalKva || 0) * n; drawAir += (d.utilities?.compressedAir?.flowLpm || 0) * n; mass += kg(d.physical?.mass) * n;
      }
      if (drawKva > kva) out.push(`${k}: draws ${drawKva} kVA; its base supplies ${kva}`);
      if (drawAir > airLpm) out.push(`${k}: draws ${drawAir} L/min of compressed air; its base supplies ${airLpm}`);
      if (base.massLimit && mass > kg(base.massLimit)) out.push(`${k}: weighs ${Math.round(mass)} kg fitted; its base carries ${kg(base.massLimit)}`);
    }
    for (const e of equipment) if (e.definitionRef && !(defs.has(e.definitionRef) || cfg.has(e.definitionRef))) out.push(`${e.equipmentId}: an instance of ${e.definitionRef}, neither a definition nor a configuration at a version`);
    return out;
  };
  const cfgs = of('standard/configuration.schema.json'), equipment = of('standard/equipment-capability.schema.json');
  const flowIds = new Set(of('standard/line-flow.schema.json').map((f) => f.flowId)), placementIds = new Set(of('standard/placement.schema.json').map((p) => p.placementId));
  for (const p of configProblems(cfgs, equipment, flowIds, placementIds)) fail('examples', p);
  const refit = cfgs.find((c) => c.baseRef && (c.fitted || []).length), unit = equipment.find((e) => e.definitionRef);
  const def = equipment.find((e) => e.version && !e.definitionRef);
  const seededC = [
    ['a refit drawing more power than its base supplies', refit && configProblems([...cfgs, { ...refit, version: '9.0.0', fitted: [{ definitionRef: refit.fitted[0].definitionRef, count: 50 }] }], equipment, flowIds, placementIds)],
    ['a refit drawing more compressed air than its base supplies', refit && configProblems([...cfgs, { ...refit, version: '9.0.1', fitted: refit.fitted.map((f) => ({ ...f, count: 20 })) }], equipment, flowIds, placementIds)],
    ['a refit on a base not on record', refit && configProblems([...cfgs, { ...refit, version: '9.0.2', baseRef: 'shop-1:cfg:nowhere@1.0.0' }], equipment, flowIds, placementIds)],
    ['a fitted machine that is not a shared definition at the version named', refit && configProblems([...cfgs, { ...refit, version: '9.0.3', fitted: [{ definitionRef: refit.fitted[0].definitionRef.replace(/@.*/, '@9.9.9') }] }], equipment, flowIds, placementIds)],
    ['two different configurations at one version', refit && configProblems([...cfgs, { ...refit, name: 'changed' }], equipment, flowIds, placementIds)],
    ['a definition changed in place at the same version', def && configProblems(cfgs, [...equipment, { ...def, name: 'changed' }], flowIds, placementIds)],
    ['a unit naming a configuration not on record', unit && configProblems(cfgs, [...equipment, { ...unit, equipmentId: 'shop-1:cell:x', definitionRef: 'shop-1:cfg:nowhere@1.0.0' }], flowIds, placementIds)],
    ['a configuration running a line flow not described', refit && configProblems([...cfgs, { ...refit, version: '9.0.4', lineFlowRefs: ['shop-1:flow:nowhere'] }], equipment, flowIds, placementIds)],
  ];
  for (const [what, problems] of seededC) if (!problems || !problems.length) fail('scripts/check.mjs', `accepts ${what}`);
  const cs = ajv.getSchema(idOf('standard/configuration.schema.json'));
  const base = cfgs.find((c) => (c.interfaces || []).some((i) => i.class === 'compressed_air'));
  if (cs && base && cs({ ...base, interfaces: base.interfaces.map((i) => (i.class === 'compressed_air' ? { ...i, filtration: undefined } : i)).map((i) => JSON.parse(JSON.stringify(i))) })) fail('standard/configuration.schema.json', 'accepts compressed air with no filtration class');
  if (cs && base && cs({ ...base, interfaces: base.interfaces.map((i) => (i.class === 'electrical' ? { ...i, rating: { phases: 3 } } : i)) })) fail('standard/configuration.schema.json', 'accepts a power interface with no voltage');
}

// 4l. A placement's services are rated in their class's own vocabulary and name who supplies them, and a site meets the
// connection plate of every configuration placed on it (coupling.mjs): power at the voltage, phases and frequency drawn
// and enough of it, water, air and gas at the pressure needed and enough of it, lifting and structure that carry the
// load, and somewhere for every egress to go. Each rule is proven on a seeded defect.
{
  const of = (schema) => manifest.filter((e) => e.schema === schema && existsSync(join(ROOT, e.example))).map((e) => ({ rel: e.example, doc: load(e.example) }));
  const configurations = new Map(of('standard/configuration.schema.json').map(({ doc }) => [`${doc.configurationId}@${doc.version}`, doc]));
  const equipment = new Map(of('standard/equipment-capability.schema.json').map(({ doc }) => [doc.equipmentId, doc]));
  const placements = of('standard/placement.schema.json');
  for (const { rel, doc } of placements) for (const f of couplingFindings(doc, configurations, equipment)) fail(rel, f.problem);
  const withServices = placements.find(({ doc }) => (doc.services || []).length)?.doc;
  if (!withServices) fail('examples', 'no placement states its services, so the coupling rules are unproven');
  const swap = (cls, edit) => ({ ...withServices, services: withServices.services.map((s) => (s.class === cls ? edit(JSON.parse(JSON.stringify(s))) : s)) });
  const findings = (doc) => couplingFindings(doc, configurations, equipment);
  const seeded = withServices && [
    ['a 480 V three-phase need on a 208 V service', findings(swap('electrical', (s) => ({ ...s, rating: { ...s.rating, voltage: { value: 208, uom: 'VLT' } } })))],
    ['a three-phase need on a single-phase service', findings(swap('electrical', (s) => ({ ...s, rating: { ...s.rating, phases: 1 } })))],
    ['more power drawn than the site supplies', findings(swap('electrical', (s) => ({ ...s, rating: { ...s.rating, apparentPower: { value: 5, uom: 'KVA' } } })))],
    ['an air need above the service\'s pressure', findings(swap('compressed_air', (s) => ({ ...s, rating: { ...s.rating, pressureMin: { value: 2, uom: 'BAR' }, pressureMax: { value: 4, uom: 'BAR' } } })))],
    ['more air drawn than the site supplies', findings(swap('compressed_air', (s) => ({ ...s, rating: { ...s.rating, flow: { value: 100, numerator: 'LTR', denominator: 'MIN' } } })))],
    ['an extraction egress with nowhere to go', findings({ ...withServices, services: withServices.services.filter((s) => s.class !== 'extraction') })],
    ['a load the site\'s lifting cannot carry', findings(swap('lifting', (s) => ({ ...s, rating: { capacity: { value: 1000, uom: 'KGM' } } })))],
    ['a data link sharing no protocol with the site', findings(swap('data', (s) => ({ ...s, protocols: ['PROFINET'] })))],
    ['a required interface no service supplies', findings({ ...withServices, services: withServices.services.filter((s) => s.class !== 'compressed_air') })],
    ['a rating field outside its class\'s vocabulary', vocabularyProblems({ class: 'compressed_air', rating: { voltage: { value: 480, uom: 'VLT' } } }, 'seeded')],
  ];
  for (const [what, problems] of seeded || []) if (!problems || !problems.length) fail('scripts/check.mjs', `accepts ${what}`);
  const pl = ajv.getSchema(idOf('standard/placement.schema.json'));
  const svc = withServices?.services[0];
  if (pl && svc) {
    const { supplier, ...noSupplier } = svc;
    if (pl({ ...withServices, services: [noSupplier] })) fail('standard/placement.schema.json', 'accepts a service with no supplier');
    if (pl({ ...withServices, services: [{ ...svc, class: 'steam' }] })) fail('standard/placement.schema.json', 'accepts a service naming a class outside the interface classes');
    if (pl({ ...withServices, services: [{ ...svc, price: { value: 1, uom: 'USD' } }] })) fail('standard/placement.schema.json', 'accepts a price on a service');
  }
}

// 4m. A job order's units hold together: when an order lists its items, it lists one per unit, so the number of items
// equals quantity.value (a rule the schema cannot state). The schema refuses an order carrying a file, a range with no
// unit, an item with no identifier or carrying values of its own, a definition with no version, and a replaced order
// named by anything but an identifier. Each rule is proven on a seeded defect.
{
  const orders = manifest.filter((e) => e.schema === 'standard/job-order.schema.json' && existsSync(join(ROOT, e.example))).map((e) => ({ rel: e.example, doc: load(e.example) }));
  const itemProblems = (o) => (Array.isArray(o.items) && o.items.length !== o.quantity?.value ? [`${o.jobOrderId}: lists ${o.items.length} item(s) for a quantity of ${o.quantity?.value}`] : []);
  for (const { rel, doc } of orders) for (const p of itemProblems(doc)) fail(rel, p);
  const withItems = orders.find(({ doc }) => (doc.items || []).length && doc.definition)?.doc;
  if (!withItems) fail('examples', 'no job order lists its items at a definition, so the job order rules are unproven');
  if (!orders.some(({ doc }) => doc.supersedes && doc.quantity.value === 0)) fail('examples', 'no job order withdraws another, so a withdrawal is unshown');
  const copy = (o) => JSON.parse(JSON.stringify(o));
  if (withItems && !itemProblems({ ...withItems, quantity: { ...withItems.quantity, value: withItems.items.length + 1 } }).length) fail('scripts/check.mjs', 'accepts an order whose items count differs from its quantity');
  const jo = ajv.getSchema(idOf('standard/job-order.schema.json'));
  if (jo && withItems) {
    const measure = (o) => { const c = copy(o); const op = c.operations.find((x) => x.process === 'measure'); op.parameters = [{ name: op.parameters[0].name, min: op.parameters[0].min }]; return c; };
    const { itemId, ...noId } = withItems.items[0];
    const { version, ...noVersion } = withItems.definition;
    const refused = [
      ['an order carrying a file', { ...withItems, files: ['trapeze-001.step'] }],
      ['a range with no unit', measure(withItems)],
      ['an item with no identifier', { ...withItems, items: [noId, ...withItems.items.slice(1)] }],
      ['an item carrying values of its own', { ...withItems, items: [{ ...withItems.items[0], parameters: [{ name: 'length', values: [300], uom: 'MMT' }] }, ...withItems.items.slice(1)] }],
      ['a definition with no version', { ...withItems, definition: noVersion }],
      ['a replaced order named by anything but an identifier', { ...withItems, supersedes: 'ORDER 0101' }],
    ];
    for (const [what, doc] of refused) if (jo(doc)) fail('standard/job-order.schema.json', `accepts ${what}`);
  }
}

// 4p. A record named at a version (common definitionAtVersion) is the record at that version. Where the record is among
// the examples: a record that states a version of its own is named at that version, and one that states none is named by
// sha256:<hex> of its file; a digest, where given, is sha256:<hex> of the file's bytes. A line flow's station names its
// timing by identifier only (the schema refuses a pinned timingRef), so a timing's new version moves no flow. A
// simulation run names what it read with the digest of the bytes read (the schema requires it). Each rule is proven on a
// seeded defect.
{
  const ID_KEYS = ['flowId', 'timingId', 'configurationId', 'studyId', 'runId', 'placementId', 'equipmentId', 'kpiId'];
  const sha = (text) => `sha256:${createHash('sha256').update(text).digest('hex')}`;
  const byId = new Map();
  for (const { example } of manifest) {
    if (!existsSync(join(ROOT, example))) continue;
    const doc = load(example);
    const key = ID_KEYS.find((k) => typeof doc[k] === 'string');
    if (key && !byId.has(doc[key])) byId.set(doc[key], { doc, digest: sha(read(example)) });
  }
  const pins = (node, at = '') => {
    if (Array.isArray(node)) return node.flatMap((v, i) => pins(v, `${at}/${i}`));
    if (!node || typeof node !== 'object') return [];
    const here = typeof node.recordId === 'string' && typeof node.version === 'string' ? [{ at, pin: node }] : [];
    return [...here, ...Object.entries(node).flatMap(([k, v]) => pins(v, `${at}/${k}`))];
  };
  const pinProblems = (doc, targets = byId) => pins(doc).flatMap(({ at, pin }) => {
    const target = targets.get(pin.recordId);
    if (!target) return [];
    const out = [];
    const own = target.doc.version;
    if (own !== undefined && pin.version !== own) out.push(`${at} names ${pin.recordId} at ${pin.version}; it states its own version ${own}`);
    if (own === undefined && pin.version !== target.digest) out.push(`${at} names ${pin.recordId} at ${pin.version}; it states no version, so it is named by its digest ${target.digest}`);
    if (pin.digest !== undefined && pin.digest !== target.digest) out.push(`${at} gives ${pin.recordId} the digest ${pin.digest}; its bytes are ${target.digest}`);
    return out;
  });
  let pinned = 0;
  for (const { example } of manifest) {
    if (!existsSync(join(ROOT, example))) continue;
    const doc = load(example);
    pinned += pins(doc).length;
    for (const p of pinProblems(doc)) fail(example, p);
  }
  const has = (schema, test) => manifest.some((e) => e.schema === schema && existsSync(join(ROOT, e.example)) && test(load(e.example)));
  const obj = (r) => r && typeof r === 'object';
  if (!has('standard/line-flow.schema.json', (d) => d.version && [d.lineRef, ...(d.stations || []).map((s) => s.equipmentRef)].some(obj))) fail('examples', 'no line flow states its own version and names a record at a version');
  if (!has('standard/process-timing.schema.json', (d) => d.version && (obj(d.equipmentRef) || obj(d.partRef)))) fail('examples', 'no process timing states its own version and names a record at a version');
  if (!has('standard/configuration.schema.json', (d) => (d.lineFlowRefs || []).some(obj) || obj(d.layoutRef))) fail('examples', 'no configuration names a line flow or layout at a version');
  if (!has('standard/simulation-run.schema.json', (d) => ((d.inputs && d.inputs.refs) || []).some((r) => obj(r) && r.digest))) fail('examples', 'no simulation run names what it read with its digest');
  const runEx = manifest.find((e) => e.schema === 'standard/simulation-run.schema.json' && existsSync(join(ROOT, e.example)) && (load(e.example).inputs?.refs || []).some(obj));
  const run = runEx && load(runEx.example);
  const cfgEx = manifest.find((e) => e.schema === 'standard/configuration.schema.json' && existsSync(join(ROOT, e.example)) && (load(e.example).lineFlowRefs || []).some(obj));
  const cfg = cfgEx && load(cfgEx.example);
  const swap = (doc, f) => { const c = JSON.parse(JSON.stringify(doc)); f(c); return c; };
  const seeded = [
    ['a structural pin at a version that is not its target\'s own', cfg && pinProblems(swap(cfg, (c) => { c.lineFlowRefs = c.lineFlowRefs.map((r) => (obj(r) ? { ...r, version: '9.9.9' } : r)); }))],
    ['a read whose digest names other bytes', run && pinProblems(swap(run, (r) => { r.inputs.refs = r.inputs.refs.map((x) => (obj(x) ? { ...x, digest: `sha256:${'0'.repeat(64)}` } : x)); }))],
    ['a record with no version of its own named by anything but its digest', run && pinProblems(swap(run, (r) => { if (obj(r.studyRef)) r.studyRef = { ...r.studyRef, version: '1.0.0' }; }))],
  ];
  for (const [what, problems] of seeded) {
    if (!problems) fail('scripts/check.mjs', `has no example to prove it refuses ${what}`);
    else if (!problems.length) fail('scripts/check.mjs', `accepts ${what}`);
  }
  const lf = ajv.getSchema(idOf('standard/line-flow.schema.json'));
  const sr = ajv.getSchema(idOf('standard/simulation-run.schema.json'));
  const flowEx = manifest.find((e) => e.schema === 'standard/line-flow.schema.json' && existsSync(join(ROOT, e.example)) && (load(e.example).stations || []).some((s) => s.timingRef));
  const flow = flowEx && load(flowEx.example);
  if (lf && flow) {
    const at = (ref) => swap(flow, (f) => { f.lineRef = ref; });
    const refusedFlows = [
      ['a station naming its timing at a version', swap(flow, (f) => { const s = f.stations.find((x) => x.timingRef); s.timingRef = { recordId: s.timingRef, version: '1.0.0' }; })],
      ['a record named with no version', at({ recordId: 'shop-1:line-9' })],
      ['a record named with a property the shape does not have', at({ recordId: 'shop-1:line-9', version: '1.0.0', note: 'x' })],
      ['a record named with an empty recordId', at({ recordId: '', version: '1.0.0' })],
      ['a digest that is not sha256:<hex>', at({ recordId: 'shop-1:line-9', version: '1.0.0', digest: 'abc' })],
    ];
    for (const [what, doc] of refusedFlows) if (lf(doc)) fail('standard/line-flow.schema.json', `accepts ${what}`);
  }
  if (sr && run && sr(swap(run, (r) => { r.inputs.refs = r.inputs.refs.map((x) => (obj(x) ? { recordId: x.recordId, version: x.version } : x)); }))) fail('standard/simulation-run.schema.json', 'accepts a record read at a version with no digest');
  if (!pinned) fail('examples', 'no example names a record at a version');
}

// 4m2. limitRef is carried only by a job order's measure operation parameter: common's parameter is shared, so the
// schema cannot refuse it elsewhere; this check does, on every example, and is proven on seeded defects.
{
  const limitRefProblems = (schemaRel, doc) => {
    const out = [];
    const has = (ps) => (ps || []).some((p) => p && p.limitRef !== undefined);
    if (schemaRel === 'standard/job-order.schema.json') {
      for (const op of doc.operations || []) if (op.process !== 'measure' && has(op.parameters)) out.push(`operation ${op.sequence} (${op.process}) carries limitRef; only a measure operation's band does`);
    } else if (schemaRel === 'standard/equipment-capability.schema.json') {
      for (const pr of doc.processes || []) if (has(pr.inputs) || has(pr.outputs)) out.push(`process ${pr.process} has an input or output carrying limitRef`);
    } else if (schemaRel === 'standard/process-timing.schema.json') {
      if (has(doc.conditions)) out.push('a condition carries limitRef');
    }
    return out;
  };
  for (const e of manifest) {
    if (!existsSync(join(ROOT, e.example))) continue;
    for (const p of limitRefProblems(e.schema, load(e.example))) fail(e.example, p);
  }
  const ref = { recordId: 'shop-1:limits:trapeze-003:r2', target: { occurrenceId: 'c1', propertyUri: 'https://identifier.buildingsmart.org/uri/etim/etim/10.1/prop/EF001438' } };
  const seeded = [
    ['an equipment capability input carrying limitRef', limitRefProblems('standard/equipment-capability.schema.json', { processes: [{ process: 'saw-cut', inputs: [{ name: 'length', uom: 'MMT', max: 3000, limitRef: ref }] }] })],
    ['a process timing condition carrying limitRef', limitRefProblems('standard/process-timing.schema.json', { conditions: [{ name: 'length', uom: 'MMT', max: 600, limitRef: ref }] })],
    ['a non-measure operation parameter carrying limitRef', limitRefProblems('standard/job-order.schema.json', { operations: [{ sequence: 1, process: 'saw-cut', parameters: [{ name: 'length', uom: 'MMT', max: 600, limitRef: ref }] }] })],
  ];
  for (const [what, problems] of seeded) if (!problems.length) fail('scripts/check.mjs', `accepts ${what}`);
  if (limitRefProblems('standard/job-order.schema.json', { operations: [{ sequence: 3, process: 'measure', parameters: [{ name: 'channel-length', uom: 'MMT', min: 200, max: 600, limitRef: ref }] }] }).length) fail('scripts/check.mjs', 'refuses a measure operation band carrying limitRef');
}

/** A quantity's figure in another unit, through the lengths' Recommendation 20 factors; undefined where it cannot be read. */
const inUnit = (q, uom) => (q.uom === uom ? q.value : MM[q.uom] !== undefined && MM[uom] !== undefined ? (q.value * MM[q.uom]) / MM[uom] : undefined);

// 4n. An order is admitted by the rule job-order states: every band inside the limit it joins, every part dimension
// inside the named equipment's inputs and work envelope. Each conformance case under
// examples/conformance/job-order-admission/ holds an order, the definition's dimensions as read, the release's limits
// and the equipment records; its order and equipment validate, and the rule gives exactly the outcome it expects. The
// cases include an admitted order and one refused order per cause.
{
  const dir = join(ROOT, 'examples', 'conformance', 'job-order-admission');
  const cases = existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.json')).sort() : [];
  const jo = ajv.getSchema(idOf('standard/job-order.schema.json'));
  const ec = ajv.getSchema(idOf('standard/equipment-capability.schema.json'));
  const seen = new Set();
  for (const n of cases) {
    const rel = `examples/conformance/job-order-admission/${n}`;
    const c = load(rel);
    if (read(rel) !== canonical(c)) fail(rel, 'not in canonical form (2-space JSON, UTF-8, trailing newline)');
    if (!c.description || !c.source) fail(rel, 'a case states what it shows (description) and where its figures come from (source)');
    if (jo && !jo(c.order)) fail(rel, `its order fails standard/job-order.schema.json: ${ajv.errorsText(jo.errors)}`);
    for (const e of c.equipment || []) if (ec && !ec(e)) fail(rel, `equipment ${e.equipmentId} fails standard/equipment-capability.schema.json: ${ajv.errorsText(ec.errors)}`);
    const got = admit(c);
    const want = c.expected || {};
    if (want.outcome === 'admitted') {
      if (!got.admitted) fail(rel, `expects the order admitted; the rule refuses it: ${got.refusals.map((r) => r.message).join('; ')}`);
      if (want.heldTo && JSON.stringify(got.heldTo) !== JSON.stringify(want.heldTo)) fail(rel, `expects each band held to ${JSON.stringify(want.heldTo)}; the rule holds ${JSON.stringify(got.heldTo)}`);
      if (want.heldTo && new Set(c.limits.map((l) => l.target?.propertyUri)).size < c.limits.length) seen.add('one property on several occurrences');
      if ((c.limits || []).some((l) => l.definedAsLimit === false)) seen.add('a deviation rendered on its nominal');
      // Where each ranged value lies in its range: on a bound, on an increment above lower, or in a range with a bound open.
      for (const v of [...(c.definition?.dimensions || []), ...(c.definition?.bends || [])].filter((x) => x.range)) {
        const at = (bound) => v.range[bound] && inUnit(v.range[bound], v.value.uom) === v.value.value;
        if (at('lower')) seen.add('a value at its range\'s lower bound');
        if (at('upper')) seen.add('a value at its range\'s upper bound');
        if (v.range.increment && v.range.lower && v.value.value > inUnit(v.range.lower, v.value.uom)) seen.add('a value on its range\'s increment, above lower');
        if (!v.range.lower || !v.range.upper) seen.add('a value in a range with a bound absent');
      }
      const named = (c.order?.operations || []).filter((o) => o.equipmentRef && (o.materials || []).length);
      if (named.some((o) => (c.definition?.dimensions || []).some((d) => d.part !== undefined && !o.materials.some((m) => m.material === d.part)))) seen.add('a station held only to the parts it works');
      seen.add('admitted');
    } else if (want.outcome === 'refused') {
      const shape = (rs) => JSON.stringify(rs.map(({ cause, operation, subject }) => ({ cause, operation, subject })));
      if (shape(got.refusals) !== shape(want.refusals || [])) fail(rel, `expects ${shape(want.refusals || [])}; the rule gives ${shape(got.refusals)}`);
      for (const r of want.refusals || []) {
        seen.add(r.cause);
        if (r.cause === 'value-outside-range') seen.add(`value-outside-range, bound ${r.subject?.bound}${r.subject?.bend ? ', on a bend field' : ''}`);
      }
      // A station whose materials name no part of the definition is held to every dimension, the parts it does not
      // name included: a refusal at that station on a dimension whose part it does not name.
      const parts = new Set((c.definition?.dimensions || []).map((d) => d.part).filter((p) => p !== undefined));
      for (const o of (c.order?.operations || []).filter((x) => x.equipmentRef && (x.materials || []).length && !x.materials.some((m) => parts.has(m.material)))) {
        const unnamed = new Set((c.definition?.dimensions || []).filter((d) => d.part !== undefined).map((d) => d.occurrence));
        if ((want.refusals || []).some((r) => r.cause === 'dimension-outside-input' && r.operation === o.sequence && unnamed.has(r.subject?.occurrence))) seen.add('dimension-outside-input at a station whose materials name no part of the definition');
      }
    } else fail(rel, 'expected.outcome is admitted or refused');
  }
  // The outcomes the cases must show: an admitted order, one property on several occurrences, a deviation rendered on
  // its nominal, a value at each bound of its type's range, on an increment and in a range with a bound absent, a
  // station held only to the parts it works, a refusal for each cause listed, a value refused on each bound of its
  // range (lower, upper, increment, unit) and on a bend field, and a station whose materials name no part of the
  // definition held to every dimension.
  const shows = (need) => (need === 'admitted' ? 'an admitted order'
    : need.startsWith('one ') ? `an admitted order with ${need}, each band held to its own limit`
      : need.startsWith('a ') ? `an admitted order with ${need}`
        : `a refusal for ${need}`);
  for (const need of ['admitted', 'one property on several occurrences', 'a deviation rendered on its nominal', 'a value at its range\'s lower bound', 'a value at its range\'s upper bound', 'a value on its range\'s increment, above lower', 'a value in a range with a bound absent', 'a station held only to the parts it works', 'band-outside-limit', 'dimension-outside-input', 'beyond-work-envelope', 'band-joins-no-limit', 'band-names-no-limit', 'band-joins-several-limits', 'limit-has-no-nominal', 'value-outside-range', 'value-outside-range, bound lower', 'value-outside-range, bound upper', 'value-outside-range, bound increment', 'value-outside-range, bound unit', 'value-outside-range, bound upper, on a bend field', 'dimension-outside-input at a station whose materials name no part of the definition']) {
    if (!seen.has(need)) fail('examples/conformance/job-order-admission', `no case shows ${shows(need)}`);
  }
}

// 4n1. A line flow and a process timing each state their own version (line-flow 0.5.0, process-timing 0.6.0). Each case
// under examples/conformance/record-version/ holds a record, the schema it is read against and whether it validates;
// the cases show, for each of the two schemas, a record with a version that validates and one without that is refused.
{
  const dir = join(ROOT, 'examples', 'conformance', 'record-version');
  const cases = existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.json')).sort() : [];
  const seen = new Set();
  for (const n of cases) {
    const rel = `examples/conformance/record-version/${n}`;
    const c = load(rel);
    if (read(rel) !== canonical(c)) fail(rel, 'not in canonical form (2-space JSON, UTF-8, trailing newline)');
    if (!c.description || !c.source) fail(rel, 'a case states what it shows (description) and where its figures come from (source)');
    const v = ajv.getSchema(idOf(c.schema));
    if (!v) { fail(rel, `names no schema of the standard (${c.schema})`); continue; }
    const ok = v(c.record);
    if (c.expected === 'valid' && !ok) fail(rel, `expects the record valid; ${c.schema} refuses it: ${ajv.errorsText(v.errors)}`);
    else if (c.expected === 'refused' && ok) fail(rel, `expects the record refused; ${c.schema} accepts it`);
    else if (c.expected !== 'valid' && c.expected !== 'refused') fail(rel, 'expected is valid or refused');
    seen.add(`${c.schema} ${c.expected}${'version' in (c.record || {}) ? ' with' : ' without'}`);
  }
  for (const schema of ['standard/line-flow.schema.json', 'standard/process-timing.schema.json']) {
    for (const need of ['valid with', 'refused without']) {
      if (!seen.has(`${schema} ${need}`)) fail('examples/conformance/record-version', `no case shows a ${schema.slice(9, -12)} ${need === 'valid with' ? 'with a version, valid' : 'without a version, refused'}`);
    }
  }
}

// 4n2. A band named in the target form names the limit it carries: a band whose name is <occurrenceId>#... is named
// from its limitRef's target alone, a bend by its position counted from 1, so the name and the limitRef never
// disagree. Checked on every job order example and every admission case's order; each rule is proven on a seeded defect.
{
  const nameProblems = (doc) => {
    const out = [];
    for (const op of doc.operations || []) for (const p of op.parameters || []) {
      if (!p.limitRef || typeof p.name !== 'string' || !p.name.includes('#')) continue;
      const want = bandName(p.limitRef.target);
      if (p.name !== want) out.push(`operation ${op.sequence}: band ${p.name} is named in the target form but its limitRef names ${want}`);
    }
    return out;
  };
  const dir = join(ROOT, 'examples', 'conformance', 'job-order-admission');
  const caseOrders = existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.json')).map((n) => [`examples/conformance/job-order-admission/${n}`, load(`examples/conformance/job-order-admission/${n}`).order || {}]) : [];
  const orders = [...manifest.filter((e) => e.schema === 'standard/job-order.schema.json' && existsSync(join(ROOT, e.example))).map((e) => [e.example, load(e.example)]), ...caseOrders];
  for (const [rel, doc] of orders) for (const p of nameProblems(doc)) fail(rel, p);
  const bend = (index) => ({ recordId: 'shop-1:limits:offset-1in:r1', target: { occurrenceId: 'b1', bend: { index, field: 'angle' } } });
  const order = (name, index) => ({ $schema: idOf('standard/job-order.schema.json'), jobOrderId: 'flow-3:order-0411', quantity: { value: 1, uom: 'H87' }, operations: [{ sequence: 3, process: 'measure', parameters: [{ name, limitRef: bend(index), uom: 'DD', min: 29, max: 31 }] }] });
  if (nameProblems(order('b1#bends/1/angle', 1)).length) fail('scripts/check.mjs', 'refuses a band named b1#bends/1/angle on a limitRef to bend 1');
  if (!nameProblems(order('b1#bends/0/angle', 1)).length) fail('scripts/check.mjs', 'accepts a band named b1#bends/0/angle on a limitRef to bend 1');
  const jo = ajv.getSchema(idOf('standard/job-order.schema.json'));
  if (jo && !jo(order('b1#bends/1/angle', 1))) fail('standard/job-order.schema.json', `refuses a band whose limitRef names bend 1: ${ajv.errorsText(jo.errors)}`);
  if (jo && jo(order('b1#bends/0/angle', 0))) fail('scripts/check.mjs', 'accepts a band whose limitRef counts its bend from 0');
}

// 4o. A job order reaches ISA-95 by the mapping job-order states: each fixture under examples/conformance/isa95/ is
// what the mapping writes for its order (the B2MML JobOrder file and the OPC 10031-4 Job Order Receiver calls), every
// mapped field round-trips through both, and a superseding order cancels or aborts the one it replaces before it is
// stored. Each rule is proven on a seeded defect.
{
  for (const rel of ORDERS) {
    if (!existsSync(join(ROOT, rel))) { fail(rel, 'names an order with no example'); continue; }
    const want = generated(rel);
    let xml, sequence;
    try {
      xml = readFixture(rel, '.b2mml.xml');
      sequence = JSON.parse(readFixture(rel, '.opc-10031-4.json'));
    } catch {
      fail(FIXTURES, `lacks the ISA-95 fixtures of ${rel}`);
      continue;
    }
    if (xml !== want.xml || canonical(sequence) !== canonical(want.sequence)) fail(FIXTURES, `the fixtures of ${rel} are not what the mapping writes for it`);
    for (const p of mappingProblems(load(rel), xml, sequence.calls || [])) fail(rel, p);
  }
  const order = load(ORDERS[0]);
  const superseding = ORDERS.map(load).find((o) => o.supersedes && o.quantity.value > 0);
  const param = /\s*<JobOrderParameter>\s*<ID>flowRef<\/ID>[\s\S]*?<\/JobOrderParameter>/;
  // The job order parameter IDs on one order are unique: a band that names its limit is keyed by the limit's target,
  // so one property on several occurrences gives one ID per occurrence. Proven on a seeded defect.
  const dupIds = (o) => { const ids = orderParameters(o).map((p) => p.id); return ids.filter((x, n) => ids.indexOf(x) !== n); };
  for (const rel of ORDERS) for (const d of dupIds(load(rel))) fail(rel, `maps two parameters to the one ID ${d}`);
  {
    const EF = 'https://identifier.buildingsmart.org/uri/etim/etim/10.1/prop/EF001438';
    const lr = (o) => ({ recordId: 'shop-1:limits:trapeze-003:r2', target: { occurrenceId: o, propertyUri: EF } });
    const op = (ps) => ({ jobOrderId: 'flow-3:order-0301', quantity: { value: 1, uom: 'SET' }, operations: [{ sequence: 3, process: 'measure', parameters: ps }] });
    const band = (o) => ({ name: 'length', propertyUri: EF, uom: 'MMT', min: 200, max: 600, ...(o ? { limitRef: lr(o) } : {}) });
    if (dupIds(op([band('c1'), band('r1')])).length) fail('scripts/isa95.mjs', 'maps two bands naming different limits to one ID');
    if (!dupIds(op([band(), band()])).length) fail('scripts/check.mjs', 'accepts two parameters mapped to one ID');
  }
  const seeded = [
    ['a B2MML file whose ID differs from the jobOrderId', mappingProblems(order, toB2mml(order).replace(`<ID>${order.jobOrderId}</ID>`, '<ID>flow-2:order-9999</ID>'), calls(order).calls)],
    ['a mapped parameter missing from the B2MML file', mappingProblems(order, toB2mml(order).replace(param, ''), calls(order).calls)],
    ['a superseding order stored without the Cancel or Abort of the order it replaces', superseding && mappingProblems(superseding, toB2mml(superseding), calls(superseding).calls.filter((c) => c.method !== 'Cancel' && c.method !== 'Abort'))],
  ];
  for (const [what, problems] of seeded) if (!problems || !problems.length) fail('scripts/check.mjs', `accepts ${what}`);
}

// 4p. A change to an order is sent, or refused, by the change window job-order states: the replaced order's OPC
// 10031-4 state is read from its job response. Not started (no response, or accepted): Cancel, then Store of the new
// order. Running (in-progress): Abort, then Store. Ended (completed or partial), rejected, or already superseded: the
// change is refused with its cause and subject. A withdrawal (quantity 0) is the Cancel or Abort alone. Each
// conformance case under examples/conformance/job-order-change/ holds the order, the replaced order with its job
// response (or null) and its successor (or none), and the expected outcome; the rule gives exactly that outcome.
{
  const dir = join(ROOT, 'examples', 'conformance', 'job-order-change');
  const cases = existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.json')).sort() : [];
  const jo = ajv.getSchema(idOf('standard/job-order.schema.json'));
  const jr = ajv.getSchema(idOf('standard/job-response.schema.json'));
  const seen = new Set();
  for (const n of cases) {
    const rel = `examples/conformance/job-order-change/${n}`;
    const c = load(rel);
    if (read(rel) !== canonical(c)) fail(rel, 'not in canonical form (2-space JSON, UTF-8, trailing newline)');
    if (!c.description || !c.source) fail(rel, 'a case states what it shows (description) and where its figures come from (source)');
    const r = c.replaced || {};
    if (jo && !jo(c.order)) fail(rel, `its order fails standard/job-order.schema.json: ${ajv.errorsText(jo.errors)}`);
    if (jo && !jo(r.order)) fail(rel, `its replaced order fails standard/job-order.schema.json: ${ajv.errorsText(jo.errors)}`);
    if (r.response !== null && jr && !jr(r.response)) fail(rel, `its job response fails standard/job-response.schema.json: ${ajv.errorsText(jr.errors)}`);
    if (!c.order?.supersedes || c.order.supersedes !== r.order?.jobOrderId) fail(rel, 'the order supersedes the replaced order, by its jobOrderId');
    if (r.response && r.response.jobOrderRef !== r.order?.jobOrderId) fail(rel, 'the job response answers the replaced order (jobOrderRef)');
    const got = calls(c.order, { response: r.response, successor: r.successor });
    const want = c.expected || {};
    if (want.outcome === 'sent') {
      const shape = got.outcome === 'sent' ? got.calls.map((x) => ({ method: x.method, jobOrderId: x.JobOrderID ?? x.JobOrder.JobOrderID })) : got;
      if (JSON.stringify(shape) !== JSON.stringify(want.calls || [])) fail(rel, `expects ${JSON.stringify(want.calls)}; the rule gives ${JSON.stringify(shape)}`);
      else seen.add(want.calls.map((x) => x.method).join(' then '));
    } else if (want.outcome === 'refused') {
      if (got.outcome !== 'refused' || JSON.stringify(got.refusals) !== JSON.stringify(want.refusals || [])) fail(rel, `expects ${JSON.stringify(want.refusals)}; the rule gives ${JSON.stringify(got.refusals ?? got.calls)}`);
      else for (const x of want.refusals) seen.add(x.cause);
    } else fail(rel, 'expected.outcome is sent or refused');
    if (got.outcome === 'sent' && got.calls.some((x) => x.method === 'Update')) fail(rel, 'calls Update; an order is never edited');
  }
  for (const need of ['Cancel then Store', 'Abort then Store', 'Cancel', 'Abort', 'replaced-order-ended', 'replaced-order-not-stored', 'replaced-order-superseded']) {
    if (!seen.has(need)) fail('examples/conformance/job-order-change', `no case shows ${need.startsWith('replaced-') ? `a refusal for ${need}` : `a change sent as ${need}`}`);
  }
}

// 5. Public text names the standard and the published standards it maps, nothing internal to any steward.
const FORBIDDEN = [
  [/\bd-\d{4}-\d\d-\d\d-[a-z0-9-]+/, 'an internal deliverable or decision id'],
  [/\b(?:FU|RULE|DEC)-[A-Z0-9]+(?:-[A-Z0-9]+)*/, 'an internal follow-up, rule or decision id'],
  [/\bDISPATCH-/, 'an internal work order'],
  [/schemas\.(?!openplantfloor\.org)[a-z0-9-]+(\.[a-z0-9-]+)+/i, 'another publisher\'s schema domain (the standard references other standards by name, never by $ref)'],
  [/\b[\w./-]+\.(?:py|tsx?|mjs|msg)\b/, 'a code path'],
];
const FORBIDDEN_KEYS = new Set(['x-authoring', '_metadata']);
const VALUE_KEYS = new Set(['$id', '$ref', '$schema', 'pattern', 'const', 'enum', 'examples', 'default']);
for (const rel of [...files, ...editionFiles()]) {
  walk(load(rel), (node, path) => {
    for (const [k, v] of Object.entries(node)) {
      if (FORBIDDEN_KEYS.has(k)) fail(rel, `carries ${k} at /${[...path, k].join('/')}`);
      if (typeof v !== 'string' || VALUE_KEYS.has(k)) continue;
      for (const [re, what] of FORBIDDEN) if (re.test(v)) fail(rel, `/${[...path, k].join('/')} names ${what}: "${v.match(re)[0]}"`);
    }
  });
}
for (const [re, what] of FORBIDDEN) {
  const m = read('README.md').match(re);
  if (m) fail('README.md', `names ${what}: "${m[0]}"`);
}

// 6. A published version never changes: new content needs a new version.
let versionCount = 0;
let history = false;
try {
  const r = publishedVersions();
  versionCount = r.published.size;
  history = r.history;
  for (const c of r.conflicts) fail(c.split(':')[0], c.slice(c.indexOf(':') + 2));
} catch (e) {
  fail('history', e.message);
}

if (problems.length) {
  console.error(problems.map((p) => `FAIL ${p}`).join('\n'));
  console.error(`\n${problems.length} problem(s) in ${files.length} schema(s)`);
  process.exit(1);
}
console.log(`PASS ${files.length} schema(s), ${manifest.length} example(s) and edition record(s), ${versionCount} published version(s)${history ? '' : ' (no release tag yet: working tree only)'}: canonical, closed under ${BASE}, compiled, public text clean, versions immutable`);
