#!/usr/bin/env python3
"""Reproduce the three V1 data files in an explicit destination, without editing a game repo.

Python standard library only. Example:
  python scripts/regenerate_values.py --out /tmp/xianxia-attribute-v1-rebuilt
The package's frozen equipment profiles and old enemy anchors are generation inputs;
they are not runtime formulas tied to a player.
"""
from pathlib import Path
from decimal import Decimal, localcontext, ROUND_HALF_UP
import argparse
import json
import copy

D = Decimal
Q = D('0.000001')
ROOT = Path(__file__).resolve().parent
IDS = ['health', 'attack', 'spirit', 'qiRecovery', 'physicalResist',
       'magicResist', 'crit', 'accuracy', 'critResist', 'evade', 'speed']
ABS = ['health', 'attack', 'spirit', 'qiRecovery', 'physicalResist', 'magicResist', 'speed']
PROB = {'crit': D(5), 'accuracy': D(90), 'critResist': D(2), 'evade': D(4)}
RATIOS = {'health': D('.6'), 'attack': D('.6'), 'spirit': D('.35'),
          'qiRecovery': D('.30'), 'physicalResist': D('.4'),
          'magicResist': D('.4'), 'speed': D('.15')}
PP = {'crit': D(4), 'accuracy': D(4), 'critResist': D(2), 'evade': D(3)}

def q(v):
    return D(v).quantize(Q, rounding=ROUND_HALF_UP)

def serial(v):
    if isinstance(v, D):
        return float(v)
    if isinstance(v, dict):
        return {k: serial(x) for k, x in v.items()}
    if isinstance(v, list):
        return [serial(x) for x in v]
    return v

def read(name):
    return json.loads((ROOT / name).read_text(), parse_float=D)

def write(folder, name, value):
    (folder / name).write_text(json.dumps(serial(value), ensure_ascii=False, indent=2) + '\n')

def node_key(row):
    return row['realmId'], row['periodIndex'], row['layer']

def realm_data():
    rows = []
    tutorial = [
        ('mortal', 0, '118', '14.16', '35.4', '4.72', '4.72', '11.8'),
        ('body', 0, '236', '28.32', '70.8', '9.44', '9.44', '23.6'),
        ('body', 1, '260', '31.2', '78', '10.4', '10.4', '26'),
        ('body', 2, '284', '34.08', '85.2', '11.36', '11.36', '28.4'),
    ]
    for rid, p, hp, atk, sp, regen, res, speed in tutorial:
        stats = dict(zip(IDS, map(D, [hp, atk, sp, regen, res, res,
                                     '5', '90', '2', '4', speed])))
        rows.append({'realmId': rid, 'periodIndex': p, 'layer': 1,
                     'stats': {k: q(stats[k]) for k in IDS}})
    weights = list(map(D, ['1', '1.15', '1.3', '1.45', '1.6']))
    J, M = D('1.15'), D('1.8')
    for rid, A, B, P in [('qi', 400, 1200, 3), ('foundation', 1200, 3600, 3),
                         ('jindan', 3600, 18000, 5), ('yuanying', 18000, 90000, 5)]:
        A, B = D(A), D(B)
        alpha = ((B/A)/(M * J**(P-1))).ln() / (9 * sum(weights[:P]))
        for s in range(P):
            for layer in range(1, 11):
                hp = A * J**s * (alpha * (9 * sum(weights[:s]) + (layer-1)*weights[s])).exp()
                z = (hp/400).ln() / D(3).ln()
                d = D('.15') + D('.10')*z/(1+z)
                resistance = 100*d/(1-d)
                stats = {'health': hp, 'attack': hp*D('.12'), 'spirit': 120+40*z,
                         'qiRecovery': 12+z, 'physicalResist': resistance,
                         'magicResist': resistance, **PROB, 'speed': 40+8*z}
                rows.append({'realmId': rid, 'periodIndex': s, 'layer': layer,
                             'stats': {k: q(stats[k]) for k in IDS}})
    return {'schemaVersion': 1, 'balanceVersion': 'realm-attributes-v1',
            'precisionDecimals': 6, 'statIds': IDS, 'rows': rows}

def template(stats):
    total = {k: q((PP[k] if k in PP else stats[k]*RATIOS[k])/2) for k in IDS}
    armor = q(total['health'] * D('.65'))
    return {
        'weapon': {'attack': total['attack'], 'crit': total['crit']},
        'armor': {'health': armor, 'physicalResist': total['physicalResist']},
        'helm': {'health': total['health']-armor, 'critResist': total['critResist']},
        'ring': {'spirit': total['spirit'], 'accuracy': total['accuracy']},
        'necklace': {'qiRecovery': total['qiRecovery'], 'magicResist': total['magicResist']},
        'boots': {'speed': total['speed'], 'evade': total['evade']},
    }

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', required=True, type=Path)
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    with localcontext() as ctx:
        ctx.prec = 70
        realm = realm_data()
        table = {node_key(r): r['stats'] for r in realm['rows']}
        equipment = copy.deepcopy(read('equipment_overrides_v1.json'))
        for row in equipment['rows']:
            t = template(table[node_key(row['designAnchor'])])
            row['newBaseStats'] = {
                k: q(t[p['sourceSlot']][p['sourceStat']] * D(p['fraction']))
                for k, p in row['profile'].items()
            }
            row['full10Stats'] = {k: 2*v for k, v in row['newBaseStats'].items()}
        enemies = copy.deepcopy(read('enemy_overrides_v1.json'))
        for row in enemies['rows']:
            anchor = table[node_key(row['newAnchor'])]
            row['newAnchor']['stats'] = anchor
            if row['category'] == 'dummy':
                row['newStats'] = dict(anchor)
            else:
                row['newStats'] = {
                    k: q(D(row['oldStats'][k])*anchor[k]/D(row['oldAnchor']['stats'][k]))
                       if k in ABS else row['oldStats'][k]
                    for k in IDS
                }
        write(args.out, 'realm_attributes_v1.json', realm)
        write(args.out, 'equipment_overrides_v1.json', equipment)
        write(args.out, 'enemy_overrides_v1.json', enemies)
    print(json.dumps({'writtenTo': str(args.out.resolve()), 'nodes': 164,
                      'equipment': len(equipment['rows']), 'enemies': len(enemies['rows'])}, ensure_ascii=False))

if __name__ == '__main__':
    main()
