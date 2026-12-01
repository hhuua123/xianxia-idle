#!/usr/bin/env python3
"""Generate the audited Decimal50 curve for the currently playable 160 layers."""
import argparse
import json
from decimal import Decimal, ROUND_HALF_UP, localcontext
from fractions import Fraction
from pathlib import Path

BLOCKS = ((30, 30, 1, 3), (30, 72, 1, 2), (50, 198, 5, 7), (10, 60, 17, 23))
REALMS = ((0, 'qi'), (30, 'foundation'), (60, 'jindan'), (110, 'yuanying'))
DESTINATION = Path(__file__).resolve().parents[1] / 'packages/shared/config/cultivationCurve.json'


def rounded(value):
    return int(value.to_integral_value(rounding=ROUND_HALF_UP))


def generate():
    with localcontext() as context:
        context.prec = 50
        rates = [rounded(Decimal(40) * Decimal(375) ** (Decimal(n) / 120))
                 for n in range(121)]
        rounds = []
        for count, hours, first, last in BLOCKS:
            weights = [first + Fraction(last - first, count - 1) * j for j in range(count)]
            quotas = [hours * 720 * weight / sum(weights) for weight in weights]
            block = [int(quota) for quota in quotas]
            order = sorted(range(count), key=lambda j: (-(quotas[j] - block[j]), j))
            for j in order[:hours * 720 - sum(block)]:
                block[j] += 1
            rounds.extend(block)
        costs = [rate * count for rate, count in zip(rates, rounds)] + [76_000_000]
        for n in range(121, 160):
            u = Decimal(n - 120) / 250
            rates.append(rounded(Decimal(15_000) * (Decimal(2_000_000_000) /
                                                      (720 * 24 * Decimal(15_000))) ** u))
            costs.append(rounded(Decimal(76_000_000) *
                                 (Decimal(2_000_000_000) / 76_000_000) ** u))
    assert sum(rounds) == 259200 and sum(costs[:120]) == 1031794339
    rows = []
    for n, (rate, cost) in enumerate(zip(rates, costs)):
        start, realm_id = max(realm for realm in REALMS if realm[0] <= n)
        period, layer = divmod(n - start, 10)
        status = ('verified_baseline' if n < 120 else 'verified_boundary_anchor' if n == 120
                  else 'provisional_existing_realm_compatibility' if n < 159
                  else 'current_terminal_no_next_transition')
        rows.append(dict(n=n, realmId=realm_id, periodIndex=period, layer=layer + 1,
                         basePerRoundPoints=str(rate), runtimeNextCostPoints=str(cost) if n < 159 else None,
                         migrationReferenceCostPoints=str(cost),
                         baselineAllocatedRounds=rounds[n] if n < 120 else None,
                         balanceStatus=status))
    return rows


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('--check', action='store_true')
    cli.add_argument('--audit', type=Path, help='Compare each row against the independently verified dispatch JSON')
    args = cli.parse_args()
    curve = generate()
    if args.audit:
        audit = json.loads(args.audit.read_text())['rows']
        assert all(row == {key: old[key] for key in row}
                   for row, old in zip(curve, audit[:160], strict=True))
    content = json.dumps(curve, indent=2, ensure_ascii=False) + '\n'
    if args.check:
        assert DESTINATION.read_text() == content
    else:
        DESTINATION.write_text(content)
