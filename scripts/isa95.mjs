// A job order as ISA-95 carries it: the B2MML JobOrder file and the OPC 10031-4 Job Order Receiver calls, generated
// from the order by the mapping job-order states, and read back so every mapped field is proven to round-trip.
// Run with --write to regenerate the fixtures under examples/conformance/isa95/; the check compares them.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, canonical, load } from './lib.mjs';

export const B2MML_NS = 'http://www.mesa.org/xml/B2MML';
export const FIXTURES = 'examples/conformance/isa95';
// The orders whose ISA-95 forms are fixtures; the order each replaces has no job response, so it has not started.
export const ORDERS = [
  'examples/job-order.trapeze-001.json',
  'examples/job-order.trapeze-001-superseding.json',
  'examples/job-order.trapeze-001-withdrawn.json',
];

const str = (v) => String(v);

/**
 * Every mapped field of an order, as [key, value, uom] in one order: the job order identifier, the due time, the
 * produced material and its quantity, each operation's equipment, each operation's parameters (keyed by the target of
 * the limit a band names, else propertyUri, * else name), and the fields ISA-95 has no element for, as named job order parameters.
 */
export function mappedFields(order) {
  const out = [['ID', order.jobOrderId]];
  if (order.dueAt) out.push(['EndTime', order.dueAt]);
  for (const p of orderParameters(order)) for (const v of p.values) out.push(v.uom === undefined ? [`JobOrderParameter ${p.id}`, v.value] : [`JobOrderParameter ${p.id}`, v.value, v.uom]);
  for (const e of equipment(order)) out.push([`EquipmentRequirement ${e.id}`, e.equipmentId]);
  const m = produced(order);
  if (m) out.push(['MaterialRequirement produced', m.materialDefinitionId], ['MaterialRequirement produced Quantity', m.quantity.value, m.quantity.uom]);
  return out;
}

/** The named job order parameters: the order's own fields with no ISA-95 element, then each operation's parameters. */
export function orderParameters(order) {
  const out = [];
  const one = (id, value, uom) => value !== undefined && out.push({ id, values: [{ value: str(value), uom }] });
  one('issuedAt', order.issuedAt);
  one('supersedes', order.supersedes);
  one('flowRef', order.flowRef);
  if (order.partRef !== undefined && order.partRef !== order.definition?.recordId) one('partRef', order.partRef);
  one('definition.version', order.definition?.version);
  one('definition.releaseRef', order.definition?.releaseRef);
  (order.items || []).forEach((it, i) => {
    one(`items.${i + 1}.itemId`, it.itemId);
    one(`items.${i + 1}.placeRef`, it.placeRef);
    one(`items.${i + 1}.definition.recordId`, it.definition?.recordId);
    one(`items.${i + 1}.definition.version`, it.definition?.version);
    one(`items.${i + 1}.definition.releaseRef`, it.definition?.releaseRef);
  });
  for (const op of order.operations || []) {
    for (const p of op.parameters || []) {
      const t = p.limitRef?.target;
      const key = t
        ? `operation.${op.sequence}.${t.occurrenceId}.${t.bend ? `bend.${t.bend.index}.${t.bend.field}` : t.propertyUri}`
        : `operation.${op.sequence}.${p.propertyUri ?? p.name}`;
      if (p.min !== undefined) out.push({ id: `${key}.min`, name: p.name, values: [{ value: str(p.min), uom: p.uom }] });
      if (p.max !== undefined) out.push({ id: `${key}.max`, name: p.name, values: [{ value: str(p.max), uom: p.uom }] });
      if (p.values) out.push({ id: `${key}.values`, name: p.name, values: p.values.map((v) => ({ value: str(v), uom: p.uom })) });
    }
  }
  return out;
}

const equipment = (order) => (order.operations || []).filter((op) => op.equipmentRef).map((op) => ({ id: `operation.${op.sequence}`, equipmentId: op.equipmentRef }));
const produced = (order) => {
  const id = order.definition?.recordId ?? order.partRef;
  return id === undefined ? undefined : { materialDefinitionId: id, quantity: { value: str(order.quantity.value), uom: order.quantity.uom } };
};

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unesc = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** The B2MML JobOrder file, its elements in the order B2MML's JobOrderType sequence states. */
export function toB2mml(order) {
  const L = ['<?xml version="1.0" encoding="UTF-8"?>', `<JobOrder xmlns="${B2MML_NS}">`, `  <ID>${esc(order.jobOrderId)}</ID>`];
  if (order.dueAt) L.push(`  <EndTime>${esc(order.dueAt)}</EndTime>`);
  for (const p of orderParameters(order)) {
    L.push('  <JobOrderParameter>', `    <ID>${esc(p.id)}</ID>`);
    for (const v of p.values) L.push('    <Value>', `      <ValueString>${esc(v.value)}</ValueString>`, ...(v.uom ? [`      <UnitOfMeasure>${esc(v.uom)}</UnitOfMeasure>`] : []), '    </Value>');
    if (p.name !== undefined) L.push(`    <Description>${esc(p.name)}</Description>`);
    L.push('  </JobOrderParameter>');
  }
  for (const e of equipment(order)) L.push('  <EquipmentRequirement>', `    <ID>${esc(e.id)}</ID>`, `    <EquipmentID>${esc(e.equipmentId)}</EquipmentID>`, '  </EquipmentRequirement>');
  const m = produced(order);
  if (m) {
    L.push('  <MaterialRequirement>', '    <ID>produced</ID>', `    <MaterialDefinitionID>${esc(m.materialDefinitionId)}</MaterialDefinitionID>`, '    <MaterialUse>Produced</MaterialUse>');
    L.push('    <Quantity>', `      <QuantityString>${esc(m.quantity.value)}</QuantityString>`, `      <UnitOfMeasure>${esc(m.quantity.uom)}</UnitOfMeasure>`, '    </Quantity>', '  </MaterialRequirement>');
  }
  L.push('</JobOrder>');
  return L.join('\n') + '\n';
}

const blocks = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))].map((m) => m[1]);
const first = (xml, tag) => { const b = blocks(xml, tag)[0]; return b === undefined ? undefined : unesc(b.trim()); };

/** The mapped fields read back from a B2MML JobOrder file this mapping wrote. */
export function fromB2mml(xml) {
  const body = xml.replace(/<JobOrderParameter>[\s\S]*?<\/JobOrderParameter>|<EquipmentRequirement>[\s\S]*?<\/EquipmentRequirement>|<MaterialRequirement>[\s\S]*?<\/MaterialRequirement>/g, '');
  const out = [['ID', first(body, 'ID')]];
  const end = first(body, 'EndTime');
  if (end !== undefined) out.push(['EndTime', end]);
  for (const p of blocks(xml, 'JobOrderParameter')) {
    const id = first(p, 'ID');
    for (const v of blocks(p, 'Value')) out.push([`JobOrderParameter ${id}`, first(v, 'ValueString'), first(v, 'UnitOfMeasure')]);
  }
  for (const e of blocks(xml, 'EquipmentRequirement')) out.push([`EquipmentRequirement ${first(e, 'ID')}`, first(e, 'EquipmentID')]);
  for (const m of blocks(xml, 'MaterialRequirement')) {
    if (first(m, 'MaterialUse') !== 'Produced') continue;
    const q = blocks(m, 'Quantity')[0] || '';
    out.push(['MaterialRequirement produced', first(m, 'MaterialDefinitionID')], ['MaterialRequirement produced Quantity', first(q, 'QuantityString'), first(q, 'UnitOfMeasure')]);
  }
  return out.map(([k, v, u]) => (u === undefined ? [k, v] : [k, v, u]));
}

/** The OPC 10031-4 ISA95JobOrderDataType value of an order (the JobOrder argument of Store and StoreAndStart). */
export function toOpcJobOrder(order) {
  const jo = { JobOrderID: order.jobOrderId };
  if (order.dueAt) jo.EndTime = order.dueAt;
  jo.JobOrderParameters = orderParameters(order).flatMap((p) => p.values.map((v) => ({ ID: p.id, Value: v.value, ...(v.uom ? { EngineeringUnits: v.uom } : {}) })));
  jo.EquipmentRequirements = equipment(order).map((e) => ({ ID: e.equipmentId }));
  const m = produced(order);
  jo.MaterialRequirements = m ? [{ MaterialDefinitionID: m.materialDefinitionId, Quantity: m.quantity.value, EngineeringUnits: m.quantity.uom }] : [];
  return jo;
}

/** The mapped fields read back from an ISA95JobOrderDataType value this mapping wrote. */
export function fromOpcJobOrder(jo, order) {
  const out = [['ID', jo.JobOrderID]];
  if (jo.EndTime !== undefined) out.push(['EndTime', jo.EndTime]);
  for (const p of jo.JobOrderParameters || []) out.push(p.EngineeringUnits === undefined ? [`JobOrderParameter ${p.ID}`, p.Value] : [`JobOrderParameter ${p.ID}`, p.Value, p.EngineeringUnits]);
  // ISA95EquipmentDataType carries the equipment's ID only; the operation it serves is read by position.
  const ops = equipment(order);
  (jo.EquipmentRequirements || []).forEach((e, i) => out.push([`EquipmentRequirement ${ops[i]?.id ?? i + 1}`, e.ID]));
  for (const m of jo.MaterialRequirements || []) out.push(['MaterialRequirement produced', m.MaterialDefinitionID], ['MaterialRequirement produced Quantity', m.Quantity, m.EngineeringUnits]);
  return out;
}

/**
 * The change window: the OPC 10031-4 state of a replaced order, read from its job response's status. No response, or
 * accepted, is NotAllowedToStart or AllowedToStart (not started: the window is open, Cancel); in-progress is Running
 * or Interrupted (started: the window is closed, Abort); completed or partial is Ended; rejected is an order the
 * receiver never stored.
 */
export const WINDOW = {
  none: { state: 'NotAllowedToStart or AllowedToStart', method: 'Cancel' },
  accepted: { state: 'NotAllowedToStart or AllowedToStart', method: 'Cancel' },
  'in-progress': { state: 'Running or Interrupted', method: 'Abort' },
  completed: { state: 'Ended', cause: 'replaced-order-ended' },
  partial: { state: 'Ended', cause: 'replaced-order-ended' },
  rejected: { state: 'not stored', cause: 'replaced-order-not-stored' },
};

/**
 * The Job Order Receiver calls an order makes, or the refusal of a change: Store (or StoreAndStart) of the order; for
 * an order that supersedes another, first Cancel of the replaced order while it has not started, else Abort while it
 * runs, read from the replaced order's job response (response, or null when it has none); a withdrawal (quantity 0) is
 * that Cancel or Abort alone. A replaced order that has ended, that was rejected, or that another order already
 * supersedes (successor, its jobOrderId) is not changed: the change is refused with its cause and subject. Update is
 * never called: an order is never edited.
 * Returns { outcome: 'sent', calls } or { outcome: 'refused', refusals: [{ cause, subject }] }.
 */
export function calls(order, { response = null, successor, start = false } = {}) {
  const out = [];
  if (order.supersedes) {
    const replaced = order.supersedes;
    if (successor != null) return { outcome: 'refused', refusals: [{ cause: 'replaced-order-superseded', subject: { replaced, successor } }] };
    const status = response ? response.status : 'none';
    const w = WINDOW[status];
    if (!w) throw new Error(`job response status ${status} is not a job-response status`);
    if (w.cause === 'replaced-order-ended') return { outcome: 'refused', refusals: [{ cause: w.cause, subject: { replaced, status } }] };
    if (w.cause) return { outcome: 'refused', refusals: [{ cause: w.cause, subject: { replaced } }] };
    out.push({ method: w.method, JobOrderID: replaced, Comment: [] });
  }
  if (!(order.supersedes && order.quantity.value === 0)) out.push({ method: start ? 'StoreAndStart' : 'Store', JobOrder: toOpcJobOrder(order), Comment: [] });
  return { outcome: 'sent', calls: out };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** What is wrong with an order's ISA-95 forms: each mapped field round-trips through both, and the calls are in order. */
export function mappingProblems(order, xml, sequence) {
  const out = [];
  const want = mappedFields(order);
  const b2 = fromB2mml(xml);
  if (b2[0][1] !== order.jobOrderId) out.push(`the B2MML file's ID ${b2[0][1]} is not the order's jobOrderId ${order.jobOrderId}`);
  for (const f of want) if (!b2.some((g) => same(g, f))) out.push(`the B2MML file lacks the mapped field ${f[0]} = ${f.slice(1).join(' ')}`);
  for (const g of b2) if (!want.some((f) => same(g, f))) out.push(`the B2MML file carries ${g[0]} = ${g.slice(1).join(' ')}, which the order does not`);
  const replaces = sequence.findIndex((c) => (c.method === 'Cancel' || c.method === 'Abort') && c.JobOrderID === order.supersedes);
  const stores = sequence.findIndex((c) => c.method === 'Store' || c.method === 'StoreAndStart');
  const withdraws = order.supersedes && order.quantity.value === 0;
  if (order.supersedes && replaces < 0) out.push(`supersedes ${order.supersedes} but neither cancels nor aborts it`);
  if (order.supersedes && stores >= 0 && replaces > stores) out.push(`stores the new order before cancelling or aborting ${order.supersedes}`);
  if (withdraws && stores >= 0) out.push('withdraws an order but stores one');
  if (!withdraws && stores < 0) out.push('makes no Store or StoreAndStart call');
  if (stores >= 0) {
    const back = fromOpcJobOrder(sequence[stores].JobOrder, order);
    for (const f of want) if (!back.some((g) => same(g, f))) out.push(`the ${sequence[stores].method} call lacks the mapped field ${f[0]} = ${f.slice(1).join(' ')}`);
    for (const g of back) if (!want.some((f) => same(g, f))) out.push(`the ${sequence[stores].method} call carries ${g[0]} = ${g.slice(1).join(' ')}, which the order does not`);
  }
  return out;
}

export const fixtureOf = (rel) => rel.slice('examples/'.length, -'.json'.length);
export function generated(rel) {
  const order = load(rel);
  return { xml: toB2mml(order), sequence: { calls: calls(order).calls } };
}

if (process.argv[1] && process.argv[1].endsWith('isa95.mjs') && process.argv.includes('--write')) {
  for (const rel of ORDERS) {
    const { xml, sequence } = generated(rel);
    writeFileSync(join(ROOT, FIXTURES, `${fixtureOf(rel)}.b2mml.xml`), xml);
    writeFileSync(join(ROOT, FIXTURES, `${fixtureOf(rel)}.opc-10031-4.json`), canonical(sequence));
  }
  console.log(`wrote ${ORDERS.length * 2} fixture(s) into ${FIXTURES}/`);
}
export const readFixture = (rel, suffix) => readFileSync(join(ROOT, FIXTURES, `${fixtureOf(rel)}${suffix}`), 'utf8');
