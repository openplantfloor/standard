# Changelog

## 0.19.0

Not additive. A line flow or a process timing with no `version` of its own, valid at 0.18.0, no longer validates; every other 0.18.0 record validates unchanged. The admission rule gains a tenth cause and holds each station only to the parts it works.

- `standard/line-flow` 0.5.0 and `standard/process-timing` 0.6.0 require `version`, the record's own version, which 0.18.0 made optional. A line flow's version moves when the line's structure moves; a timing's when its cycle, setup or changeover moves. Every such record is then named at its own version, never by its digest for want of one. To move a 0.18.0 record: add `version` (the record's first, `1.0.0`, where it stated none). The examples that stated none (`line-flow.cut-line`, `line-flow.kit-cell-pattern`, `process-timing.laser-cut-blank`) now state `1.0.0`.
- Conformance, under `examples/conformance/record-version/`: for each of the two schemas, a record with its version, valid, and the same record without it, refused. The check requires both for each.

- `standard/job-order` 0.4.2, text only, states two more things once:
  - **Range.** Every value read from the order's definition lies within the range its type states for it, where it states one: an Open Assemblies assembly-record range on an occurrence's parameter or on a bend field (`lower`, `upper`, `increment`, each in the value's unit; both bounds inclusive; an absent bound open; an increment counted from `lower` in whole steps, in decimal on the figures as written). A value outside its range is refused whatever the equipment, because the design does not allow it: the tenth admission cause, `value-outside-range`, at operation 0, subject the occurrence, the property or bend field, and the bound (`lower`, `upper` or `increment`, or `unit` where a figure of the range cannot be read in the value's unit: such a value is refused, never compared against a figure assumed).
  - **Worked parts.** An operation that names `materials` works those parts. Where a material names the part record of a part line of the order's definition, only the dimensions of the parts the operation names, and any dimension whose part is not stated, are held to its equipment's inputs and work envelope. A bought part another station places is never held to a saw that does not cut it. An operation that names no materials, or names none that is a part of the definition (a consumable alone, say), holds every dimension, as in 0.18.0.
- `scripts/admission.mjs`: a dimension or bend field as read may carry its `range`, and a dimension as read may carry `part`, the part record of its part line. `outsideRange()` names the bound a value lies outside, or `unit`. An operation's materials narrow the dimensions held only where at least one of them is a part the definition's dimensions name.
- Conformance, under `examples/conformance/job-order-admission/`:
  - a cross tee cut to 30 MMT, and one read at 61 MMT, against a cut-length range from 150 MMT to the stock length: each refused, `value-outside-range`, bound `lower`;
  - a cross tee cut to 150 MMT: admitted, on the inclusive lower bound;
  - a trapeze whose saw takes lengths from 150 MMT and names the channel and the rods as its materials: its 40 MMT anchors are not held to the saw, and the order is admitted;
  - the same trapeze with a rod cut to 60 MMT: refused at the saw on that rod alone;
  - a cross tee cut to 610 MMT against an upper bound of 609.6 MMT: refused, bound `upper`; one cut to 609.6 MMT: admitted, on the inclusive upper bound;
  - a cross tee cut to 475 MMT against a range from 150 to 600 MMT in 50 MMT steps: refused, bound `increment`; one cut to 450 MMT: admitted, six steps above `lower`;
  - a cross tee cut to 2400 MMT against a range that states `lower` alone: admitted, the absent upper bound open;
  - a cross tee whose range states its lower bound in DD: refused, bound `unit`;
  - a conduit offset's first bend read at 95 DD against an angle range from 0 to 90 DD: refused, bound `upper`, on the bend field;
  - the trapeze whose saw names only its cutting fluid, no part of the definition: every dimension is held, and the 60 MMT rod and the two 40 MMT anchors are refused at the saw.
- The check requires the cases to show a value admitted on each bound of its range, on an increment above `lower` and in a range with a bound absent; a station held only to the parts it works; a refusal for `value-outside-range` on each bound (`lower`, `upper`, `increment`, `unit`) and on a bend field; and a station whose materials name no part of the definition held to every dimension, beside the outcomes it required before. Removing any one of these cases fails the check.

## 0.18.0

Additions and text only; every 0.17.0 record validates unchanged.

- `standard/common` 0.9.0 adds `propertyUri` to `parameter`: the property's identifier in a published dictionary (a bSDD, ETIM or ECLASS property URI). It is an identifier, not a reference. The join rule is stated once, in `parameter`'s description:
  - two parameters name the same property when both carry `propertyUri` and the URIs are equal;
  - when both carry one and the URIs differ, they are different properties whatever their names;
  - when either has none, they are matched by name, as before.
  A measure operation's parameter rendered from a specification limit carries the limit target's `propertyUri`. Equipment capability inputs and outputs, job order parameters and process timing conditions take it through `parameter`; their bytes are unchanged.
- `standard/common` 0.9.0 also adds `limitRef` to `parameter`, defined once as `definitions/limitRef`: the limit a job order's measure operation band was rendered from and is held to -- the specification limit record by its `recordId`, and the limit by its `target` (an `occurrenceId`, and either a `propertyUri` or a `bend` by `index` and `field`, not both). Only a job order's measure operation parameter carries it; the check refuses it on an equipment capability input or output, a process timing condition, or any other operation's parameter.
- `standard/job-order` 0.4.1, text only, states two things once:
  - **Admission.** An order is admissible when every band lies inside the limits its definition's release carries, and every part dimension of its definition lies inside the named equipment's process inputs and work envelope. A band that carries `limitRef` is held to that limit alone. A band without one joins limits by the join rule; where it joins exactly one it is held to it, and where it joins limits on several targets (one property on several occurrences) it is refused as ambiguous, never held to each. A part's length (for a part cut to length, its cut length) meets `lengthMm`, its width `widthMm`, its height `heightMm`, and its outer diameter `diameterMinMm` and `diameterMaxMm`, compared in MMT. An order carries the band, never a figure its definition holds. A refused order names its cause and its subject.
  - **ISA-95.** The order's mapping, field by field, to B2MML's `JobOrder` (MESA B2MML Version 0701) and to OPC 10031-4 2.00.0's `ISA95JobOrderDataType` and Job Order Receiver methods: `jobOrderId` to `ID` / `JobOrderID`, `dueAt` to `EndTime`, the definition to a produced `MaterialRequirement`, each operation's equipment to an `EquipmentRequirement`, its parameters to job order parameters keyed by the target of the limit a band names (occurrence, then property or bend), else `propertyUri`, else name, so the IDs on one operation are unique, and the fields with no ISA-95 element to named job order parameters. An order is sent by `Store` (or `StoreAndStart`); an order that supersedes another is preceded by `Abort` of the replaced order if it had started, else `Cancel`; a withdrawal is that `Abort` or `Cancel` alone. Machine programs are the machine's own; the standard generates none.
- `standard/job-order` 0.4.1's text also states three more things once, text only:
  - **Rendering.** A band carries a limit's absolute bounds. A limit that states `definedAsLimit` true, or does not state it, is its own bounds. A deviation (`definedAsLimit` false) renders as the Open Assemblies standard states it for the specification limit record: the nominal plus the limit's min and the nominal plus its max, summed in decimal on the figures as written, in the nominal's unit, the nominal read at the limit's target at the version the order's definition names. A rod limited to -1 to 1 MMT on a nominal of 428 MMT renders as 427 to 429 MMT. The band is what the order carries, never the deviation. A deviation whose target states no nominal is refused, never computed against a default: the ninth admission cause, subject the limit's target.
  - **Naming.** A band rendered from a limit is named from its target alone: `<occurrenceId>#<propertyUri>` for a parameter, `<occurrenceId>#bends/<index>/<field>` for a bend. A bend is counted from 1, the first bend 1, the same number in the limit's target, the band's `limitRef`, its name and its job order parameter ID; no consumer re-bases it.
  - **Change window.** OPC 10031-4's not-started states, read from the replaced order's job response. No response, or `accepted` (NotAllowedToStart or AllowedToStart): `Cancel`, then `Store` of the new order. `in-progress` (Running or Interrupted): `Abort`, then `Store`; the job response keeps what was made. A withdrawal is the `Cancel` or `Abort` alone. `completed` or `partial` (Ended): refused, `replaced-order-ended`. `rejected`: refused, `replaced-order-not-stored`. A replaced order another order already supersedes: refused, `replaced-order-superseded`. `Update` is never used: an order is never edited.
- Edition records: OPC 10031-4 2.00.0 and B2MML Version 0701, each with the names the mapping uses, as read in the published text on 2026-12-09. IEC 62264-1 names job order among the schemas that use it.
- Conformance, under `examples/conformance/`:
  - `job-order-admission/`: two admitted orders (joined by property URI, and by name) and one refused order per cause -- a band outside its limit, a dimension outside an input's range, a part beyond the work envelope (a 550 MMT channel in a cell whose envelope is 500 mm long), a band that joins no limit, a band whose `limitRef` names no limit the release carries, and a band without `limitRef` that joins limits on several targets. One property on several occurrences is shown admitted: a trapeze's channel (450 MMT, limited to 200 to 600 MMT) and its two rods (428 MMT, limited to 427 to 429 MMT) all carry the length property, and each band is held to its own limit; a channel band reaching 650 MMT is refused against the channel's limit only. Each case holds the order, the definition's dimensions as read, the release's limits as bands and the equipment records, and its expected outcome. A partner's system proves itself by giving the same outcomes.
  - `isa95/`: an order, the order that replaces it and the order that withdraws that one, each as its B2MML file and its Job Order Receiver calls, written from the order by the mapping (`npm run isa95`).
  - `job-order-admission/` also shows a band held to a deviation rendered on its nominal (a rod band of 427 to 429 MMT admitted, one reaching 430 MMT refused), a deviation with no nominal refused, bends counted from 1 admitted, a second bend named as bend 1 (a writer counting from 0) refused against the first bend's limit, and a deviation on a bend field rendered on its nominal angle.
  - `job-order-change/`: a superseding order or a withdrawal against a replaced order in each state -- no job response, accepted, in-progress, completed, partial, rejected, and already superseded -- each with its replaced order, that order's job response and its expected calls or refusal.
- The check runs every admission case and proves the ISA-95 fixtures round-trip every mapped field. It refuses a parameter whose `propertyUri` is not a URI, a `limitRef` target with both or neither of `propertyUri` and `bend` or with no `occurrenceId`, a `limitRef` without `recordId`, `limitRef` anywhere but a measure operation's band, two job order parameters mapped to one ID, a B2MML file whose `ID` differs from the order's `jobOrderId`, a B2MML file missing a mapped parameter, a superseding order stored without the `Cancel` or `Abort` of the order it replaces, a `limitRef` that counts its bend from 0, and a band named in the target form that disagrees with its `limitRef` (`b1#bends/0/angle` on a limit on bend 1). It runs every change case, and requires the cases to show a deviation rendered on its nominal, each admission cause they showed before and the new one, each of the four call sequences and each of the three change causes. The ISA-95 fixtures are unchanged: each replaced order there has no job response, so it is cancelled.
- `standard/common` 0.9.0 adds `definitionAtVersion`, the one shape a record uses to name another at a version: `recordId`, `version` (the record's own version number, a commit, or `sha256:<hex>` of its file), and optional `digest` (`sha256:<hex>` of the bytes read) and `releaseRef`. It adds `recordRef`, a reference by identifier or at a version. `standard/job-order` 0.4.1's `definitions/definitionAtVersion` is now a `$ref` to common's, so every order that validated before validates unchanged.
- Records name what they are built from at a version, and what they read with its digest. Additions only; every 0.17.0 record validates unchanged:
  - `standard/line-flow` 0.4.0: `lineRef`, each station's `equipmentRef`, each part mix `partRef`, each shared machine's `equipmentRef` and each feed's `fromLineRef` take `recordRef`. A line flow may state its own `version`, which moves when the line's structure moves, never when a value it reads moves. A station names its timing by identifier only: a changed cycle is a new version of the process timing, and no line flow changes to take it.
  - `standard/process-timing` 0.5.0: `equipmentRef` and `partRef` take `recordRef`. A timing may state its own `version`; a changed cycle, setup or changeover is a new version of the timing.
  - `standard/configuration` 0.2.0: each of `lineFlowRefs` and `layoutRef` takes `recordRef`.
  - `standard/simulation-run` 0.2.0: `studyRef` takes `recordRef`; each of `inputs.refs` is an identifier, or a record at the version read with its `digest`, which is then required.
- A record named at a version is named at its own version where it states one, and by its digest where it states none. A structural record (a line flow, a configuration) names no value's version: the run states which version of a timing it read, so a moved value gives a new value version and a new run, and no structural record changes.
- The check refuses a record named at a version other than its own, a record with no version of its own named by anything but its digest, a digest that is not the bytes of the record named, a station naming its timing at a version, a record named with no version, with a property the shape does not have or with an empty `recordId`, and a run's read at a version with no digest. The examples carry a line flow and a process timing at their own versions naming records at a version, a configuration naming its line flow at its version, and a run naming its study and each record it read with the digest of the bytes read.

## 0.17.0

Additions only; every 0.16.0 record validates unchanged.

- `standard/job-order` 0.4.0 adds four optional properties, all by reference:
  - `definition`: the part or assembly record the order makes, at one version (`recordId`, `version`), and the release that issued that version for making (`releaseRef`). The shape is `definitions/definitionAtVersion`. Models, drawings and requirement files are read from the release; an order carries no file.
  - `supersedes`: the order this one replaces, by its identifier. An order is never edited: a change to the work is a new order naming the one it replaces. An order that supersedes another with a quantity of 0 withdraws it.
  - `issuedAt`: when the flow issued the order.
  - `items`: the units the order makes, one entry each, by `itemId`, with `placeRef` (the placed element's own record identifier, one identifier across the order, its job response and the unit's inspection) and, for a variant, the unit's own `definition`.
- An order carries no value a record holds: a unit's values are read from its definition's occurrences at the version named and from its placed element. A measure operation's min and max are the limits rendered from the released specification limit the release carries.
- The job response is unchanged.
- The check refuses:
  - an order whose items count differs from `quantity.value` (when items are present, the number of items equals `quantity.value`; the schema cannot state this);
  - an order carrying a file, a range with no unit, an item with no identifier, an item carrying values of its own, a definition with no version, and a replaced order named by anything but an identifier.
- Examples: a trapeze order as a 0.3.0 order states it; the same order at its definition and release with two units and where each goes; the order that replaces it; the order that withdraws that one; and an order for a 1 in EMT conduit offset at its definition.

## 0.16.0

Additions only; every 0.15.1 record validates unchanged.

- `standard/placement` 0.2.0 adds `services`: what a site supplies to the equipment placed on it and receives from it, and who supplies each. A service names an interface class (the configuration's interface classes, by reference), a direction (`supply` or `receive`), its rating in the class's own vocabulary, its protocols, connector and code standards, the supplying party by URI, its coverage and its evidence. A service carries no price or commercial term.
- The check reads a placement with the configurations placed on it and names every interface the site cannot meet (`scripts/coupling.mjs`): power at the voltage, phases and frequency drawn, and at least the apparent power drawn; water, air and gas at the pressure needed and at least the flow drawn; lifting and structure that carry the load; data and controls sharing a protocol; and a receiving service for every egress (sanitary, vent, condensate, hvac exhaust, extraction).
- The check refuses:
  - a service with no supplier, a class outside the interface classes, or a price;
  - a rating field outside its class's vocabulary;
  - a 480 V three-phase need on a 208 V service, a three-phase need on a single-phase service, and more power drawn than supplied;
  - an air need above the service's pressure, and more air drawn than supplied;
  - an extraction egress with nowhere to go, a load the site's lifting cannot carry, a data link sharing no protocol with the site, and a required interface no service supplies.
- Example: bay 2 of a shop, with the kitting cell placed on it and the five services the bay supplies or receives.

## 0.15.1

Description only; every 0.15.0 record validates unchanged.

- `standard/common` 0.8.1: `label` also names identification printed directly on the work (inkjet), beside a label or sticker, printed or applied. A laser-etched mark stays `mark`.

## 0.15.0

Additions only; every 0.14.0 record validates unchanged.

- `standard/common` 0.8.0 adds the process `label`: identification put on the work or its carrier with a label or sticker, printed or applied. It is not a manufacturing process; its group is `not-a-manufacturing-process`. `mark` stays a material-removing mark (laser engraving or ablation, such as an etched QR code), and `coat` a coating that protects or finishes the work. Before 0.8.0 a printed or applied label was recorded as `coat`; such a record still validates and can be re-recorded as `label`.

## 0.14.0

Additions only; every 0.13.0 record validates unchanged.

- `standard/line-flow` 0.3.0 adds `unit.partMix`: the parts a line makes, each by reference to its part or assembly record (`partRef`), with its share of the output once the mix is known (`share`) -- the shape a cell performance requirement's `partMix` uses for a cell.
- `standard/process-timing` 0.4.0 adds `partRef`: the part or part family a cycle holds for, so a station has a cycle per part.
- `standard/simulation-run` 0.1.1, description only: a part's capacity is an output whose existing `scopeRef` names the part.
- The check refuses:
  - a part named twice in one mix;
  - part mix shares summing over 1;
  - a timing for a part that no line flow running its equipment has in its mix;
  - a run reading a line flow with a part mix that scopes an output to anything but that line, its flow, one of its stations' equipment or a part of the mix.
- Examples: a bend line making two conduit parts in a mix, a bend timing for each part, its study, and a run reporting the line's and each part's cycle.

## 0.13.0

Additions only; every 0.12.0 record validates unchanged.

- `standard/configuration` 0.1.0: a versioned configuration of a shop or of a built unit, such as a production cell, a pod or a volumetric module. A base states its interfaces, mass, mass limit, envelope, centre of gravity, lift points and materials. The interfaces cover what crosses its boundary: power, water, drainage and vent, air and its filtration, gas, extraction, data and controls, fire suppression, structure and lifting. A refit names its base at a version, the equipment it fits by shared definition at a version, its layout and its line flows. A shop is a configuration of the same shape. Interfaces follow the port and utility model of the Center for Offsite Construction's Configure-to-Order Interface Standard (CIS), with every figure a UN/CEFACT Recommendation 20 quantity or rate. The check refuses:
  - a refit drawing more power or compressed air than its base supplies;
  - a refit heavier, fitted, than its base's mass limit;
  - a base not on record;
  - a fitted machine that is not a shared definition at the version named;
  - two different configurations, or two different definitions, at one version;
  - a unit naming a configuration not on record;
  - a layout or line flow not described;
  - compressed air or extraction with no filtration class, and power with no voltage.
- `standard/equipment-capability` 0.9.0 adds two fields:
  - `version`: a shared definition, what a kind of machine is, at a version that never changes.
  - `definitionRef`: what a machine or a built unit is an instance of, at a version. A refit points a unit at another configuration.
- `standard/line-flow` 0.2.0 adds `patternRef`: the line flow a line follows when lines of one kind share one layout. The line has the pattern's stations, sequence for sequence, and each station may run its own equipment and timing. The check refuses:
  - a pattern no line flow describes, or the line itself;
  - a station count that differs from the pattern's.
- Examples:
  - two shared definitions;
  - a cell base and a kitting refit of it;
  - a cell built to the refit;
  - a bathroom module with its utility interfaces;
  - a kit-cell pattern and the kitting line laid out to it.

## 0.12.0

Additions only; every 0.11.0 record validates unchanged.

- `standard/line-flow` 0.1.0: how a production line flows. Its stations in order, each a machine or cell with the process timing it runs, how many work in parallel, what each passes on and how many of those go into one unit of the line; the buffer after each station; the machines it shares with another line; what it takes from another line for each unit (for example 40 parts a kit); the rule that releases work into it; and each station's mean time between failures and to repair, on operating or calendar time, after VDI 3423. One record is one layout; an alternative layout is another record. The check refuses stations out of sequence (a gap or a repeat), a buffer of no capacity, a shared machine no station runs, a feed from a line no line flow describes, and a repair time without a time between failures.
- Examples: a cut line and a kitting line fed 40 parts a kit from it.

## 0.11.0

Additions only; every 0.10.1 record validates unchanged.

- `standard/simulation-run-trace` 0.1.0: the event trace of one replication of a simulation run -- per station, each busy, blocked, starved, down and setup interval as a start and an end in seconds (SEC) from the run's start, with the warm-up's end and the horizon. The check refuses an interval that ends before it starts, a station's intervals out of order or overlapping, and an interval after the horizon.
- `standard/placement` 0.1.0: a floor or cell frame, its origin and extent as lengths, and each piece of equipment's position (the common position) and yaw in it. The check refuses a placement naming no equipment and a machine placed twice.
- Examples: a two-station line's trace and its placement.

## 0.10.1

First publication from this repository. The standard's schemas and their versions:

- `standard/cell-performance-requirement` 0.3.0: Cell Performance Requirement
- `standard/common` 0.7.1: Open Plant Floor common definitions
- `standard/comparison` 0.1.0: Comparison
- `standard/equipment-capability` 0.8.0: Equipment capability
- `standard/extensions/air-supply` 0.1.0: Air Supply
- `standard/extensions/cell` 0.2.0: Cell
- `standard/extensions/gas-supply` 0.1.0: Gas Supply
- `standard/extensions/laser-source` 0.1.0: Laser Source
- `standard/extensions/machining-center` 0.1.0: Machining Center
- `standard/extensions/measuring-machine` 0.1.0: Measuring Machine
- `standard/extensions/plate-roll` 0.1.0: Plate Roll
- `standard/extensions/press-brake` 0.1.0: Press Brake
- `standard/extensions/robot` 0.2.0: Robot
- `standard/extensions/saw` 0.1.0: Saw
- `standard/extensions/tube-bender` 0.1.0: Tube Bender
- `standard/extensions/turning-center` 0.1.0: Turning Center
- `standard/extensions/welding` 0.1.0: Welding
- `standard/job-order` 0.3.0: Job order
- `standard/job-response` 0.4.0: Job response
- `standard/kpi-definition` 0.1.0: KPI Definition
- `standard/kpi-value` 0.1.0: KPI Value
- `standard/process-timing` 0.3.1: Process timing
- `standard/simulation-run` 0.1.0: Simulation Run
- `standard/simulation-study` 0.1.0: Simulation Study
- `standard/standard-edition` 0.1.0: Standard Edition
