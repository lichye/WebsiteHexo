---
title: Software
---

All active tools live under the [Chip-shop](https://github.com/Chip-shop) organization.

## [crisp](https://github.com/Chip-shop/crisp)

A formal verification tool for the LLM era, built around three goals:

- **Cheap**: lightweight setup and low compute cost, driven by a single short task file.
- **Real proofs**: sound, unbounded proofs—never passing bounded checks off as proofs.
- **Fast failure feedback**: rapid counterexamples and structured diagnostics for tight iteration loops.

It verifies SystemVerilog natively, supports compositional whole-chip proofs (`mode compose`), and integrates specification mining and slicing.

## Components

- [**malt**](https://github.com/Chip-shop/malt) — SystemVerilog specification miner (SMART / MAPminer; FMCAD 2025, CAV 2026, FMSD 2026).
- [**vmc-check**](https://github.com/Chip-shop/vmc-check) — Formally verified Lean 4 certificate checker for hardware model checking (`vmc-bundle-v1`).
- [**slice**](https://github.com/Chip-shop/slice) — Hardware slicing and local-verification engine.
- **Customized tool forks** — Maintained forks of [ebmc](https://github.com/Chip-shop/ebmc) and [cbmc](https://github.com/Chip-shop/cbmc) tailored for hardware verification, with fixes contributed upstream.
