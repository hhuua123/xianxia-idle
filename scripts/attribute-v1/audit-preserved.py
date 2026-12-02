"""Compare non-attribute configuration against an explicit integrated Git baseline."""
import argparse
import json
from pathlib import Path
import subprocess

from apply import CONFIG, read


def projection(config):
    for key in ('realmBase', 'periodGrowth', 'layerGrowth'):
        config['skills'].pop(key, None)
    for gear in config['skills']['gear']:
        del gear['statBonuses']
    enemies = [*config['skills']['dummies']]
    enemies.extend(floor['guard'] for floor in config['commerce']['floors'])
    for realm in config['map']['realms']:
        enemies.extend([*realm['enemies'], realm['boss'], realm['enforcer']])
    for category in ('forbidden', 'tower', 'arena'):
        key = 'projections' if category == 'arena' else 'floors'
        enemies.extend(floor['enemy'] for floor in config['trials'][category][key])
    assert len(enemies) == 83
    for enemy in enemies:
        del enemy['stats']
    for sect in config['sects']['sects']:
        del sect['starterGiftDetail']['attributes']
    return config


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('base_sha')
    base = parser.parse_args().base_sha
    repo = CONFIG.parents[2]
    names = [p.stem for p in CONFIG.glob('*.json') if p.name != 'realm_attributes_v1.json']
    old = {name: json.loads(subprocess.check_output(
        ['git', 'show', f'{base}:packages/shared/config/{name}.json'], cwd=repo)) for name in names}
    current = {name: read(CONFIG, name) for name in names}
    old, current = projection(old), projection(current)
    for name in sorted(names):
        if old[name] != current[name]:
            raise ValueError(f'{name}: unexpected non-attribute drift')
        print(f'{name}: preserved')


if __name__ == '__main__':
    main()
