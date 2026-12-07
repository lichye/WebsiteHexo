---
title: Software
---

All active tools live under the [Chip-shop](https://github.com/Chip-shop) organization.

## [crisp](https://github.com/Chip-shop/crisp)

**crisp** is a formal verification tool for the LLM era, built around three goals:

- **Cheap**: lightweight setup and low compute cost, driven by a single short task file.
- **Real proofs**: sound, unbounded proofs—never passing bounded checks off as proofs.
- **Fast failure feedback**: rapid counterexamples and structured diagnostics for tight iteration loops.

It verifies SystemVerilog natively, supports compositional whole-chip proofs (`mode compose`), and integrates specification mining and slicing.

## Components

- [**malt**](https://github.com/Chip-shop/malt) — SystemVerilog specification miner (SMART / MAPminer; FMCAD 2025, CAV 2026, FMSD 2026).
- [**slice**](https://github.com/Chip-shop/slice) — Hardware slicing and local-verification engine.
- **Customized tool forks** — Maintained forks of well-known model checkers and solvers ([ebmc](https://github.com/Chip-shop/ebmc), [cbmc](https://github.com/Chip-shop/cbmc), [cvc5](https://github.com/Chip-shop/cvc5), [bitwuzla](https://github.com/Chip-shop/bitwuzla), [cadical](https://github.com/Chip-shop/cadical), and [iverilog](https://github.com/Chip-shop/iverilog)) tailored for hardware verification, with fixes contributed upstream.
