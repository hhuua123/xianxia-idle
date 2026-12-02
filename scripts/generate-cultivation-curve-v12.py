#!/usr/bin/env python3
"""Generate rules 2 from the frozen rules 1 curve and the audited round budget."""
from decimal import Decimal, localcontext
import json
from pathlib import Path

config = Path(__file__).resolve().parents[1] / 'packages/shared/config'
rows = json.loads((config / 'cultivationCurve.json').read_text())
with localcontext() as context:
    context.prec = 50
    weights = [Decimal(n) ** Decimal('1.5') for n in range(120)]
    alpha = Decimal(259200 - 120 * 240) / sum(weights)
    quotas = [Decimal(240) + alpha * w for w in weights]
    rounds = [int(q) for q in quotas]
    order = sorted(range(1, 120), key=lambda n: (-(quotas[n] - rounds[n]), n))
    for n in order[:259200 - sum(rounds)]:
        rounds[n] += 1
for row, count in zip(rows, rounds):
    cost = str(int(row['basePerRoundPoints']) * count)
    row.update(runtimeNextCostPoints=cost, migrationReferenceCostPoints=cost,
               baselineAllocatedRounds=count)
assert sum(rounds) == 259200
assert sum(int(row['runtimeNextCostPoints']) for row in rows[:120]) == 1170544158
(config / 'cultivationCurveV12.json').write_text(json.dumps(rows, indent=2) + '\n')
