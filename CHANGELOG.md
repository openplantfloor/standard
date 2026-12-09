# Changelog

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
