# Rubik's Cube Solver

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![Rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/jiangbiehe-yuanlaidu/rubiks-cube-solver-01/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![Reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/jiangbiehe-yuanlaidu/rubiks-cube-solver-01/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

Entry for the make.fun bounty
[Build the best Rubik's Cube solver, 29 November 2026](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129).

## What it does

`main.ts` solves 3x3x3 Rubik's Cubes. It reads scrambled cubes (54-letter
facelet strings, Kociemba order, faces U R F D L B) and writes a move string
for each one that solves it, as short as it can find. It uses Kociemba's
two-phase algorithm, written from scratch: the first phase orients all
corners and edges and puts the middle-slice edges in the middle slice; the
second phase solves the cube using only U, D quarter turns and half turns of
R, L, F, B. Both phases search with IDA* guided by pruning tables that are
generated at run time from the move tables (nothing is shipped precomputed).
The search is fully deterministic: fixed node budgets, no clocks, no
randomness, so two runs on the same input write identical output.

## How to run it locally

Requires Node 22.18 or later (the program is plain TypeScript, standard
library only, nothing to install).

```sh
# One cube
mkdir -p input output
# put a 54-letter facelet string in input/cube.txt
MAKEFUN_INPUT_DIR=input MAKEFUN_OUTPUT_DIR=output node main.ts

# Ten cubes: input/instance-00/cube.txt ... input/instance-09/cube.txt
MAKEFUN_INPUT_DIR=input MAKEFUN_OUTPUT_DIR=output node main.ts
```

Each solution is printed to stdout (one per line) and written to the output
directory: one file per instance (`<name>.txt`), plus `answers.txt` with one
solution per line in instance order, and `answer.txt` / `solution.txt` with
the first instance's solution.

## Files

- `main.ts` — the whole solver (entrypoint, run with `node main.ts`)
- `LICENSE` — MIT
- `README.md` — this file
