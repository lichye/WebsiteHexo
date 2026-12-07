---
title: Software
---

## Crisp

[**Crisp**](https://github.com/Chip-shop/crisp) is a formal verification tool for the LLM era, built on three pillars:

- **Cheap**: one executable with the EBMC engine linked in, driven by a short task file.
- **Real proofs**: sound, unbounded proof modes and certified counterexamples, with optional independently replayable certificates.
- **Fast failure feedback**: rapid, structured diagnostics (exit codes, result tables, counterexample waveforms) for tight iteration loops.

Crisp verifies SystemVerilog natively, proves whole-chip properties compositionally (`mode compose`, with cutpoints and assume-guarantee obligations), and integrates specification mining and slicing.

## Components

Under [Chip-shop](https://github.com/Chip-shop):

- [**malt**](https://github.com/Chip-shop/malt): SystemVerilog assertion miner (SMART / MAPminer; FMCAD 2025, CAV 2026, FMSD 2026) that mines hardware invariants and proves them.
- [**slice**](https://github.com/Chip-shop/slice): hardware slicing and local-verification engine.
- **Solver and model-checker forks**: [ebmc](https://github.com/Chip-shop/ebmc), [cvc5](https://github.com/Chip-shop/cvc5), and [cbmc](https://github.com/Chip-shop/cbmc), maintained with cutpoints (in EBMC) and upstream fix contributions such as [cvc5/cvc5#13281](https://github.com/cvc5/cvc5/pull/13281).
