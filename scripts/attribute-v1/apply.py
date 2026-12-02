"""Apply the audited attribute snapshots by stable content ID. Run from any directory."""
import json
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
CONFIG = HERE.parents[1] / 'packages' / 'shared' / 'config'


def read(directory, name):
    return json.loads((directory / f'{name}.json').read_text())


def one(rows, key, value):
    matches = [row for row in rows if row[key] == value]
    if len(matches) != 1:
        raise ValueError(f'Expected one {key}={value}, found {len(matches)}')
    return matches[0]


def replace(entity, field, old, new):
    if entity[field] not in (old, new):
        raise ValueError(f'Attribute baseline drift in {entity.get("itemId", entity.get("name"))}')
    entity[field] = new


def main():
    config = {name: read(CONFIG, name) for name in ('skills', 'map', 'commerce', 'trials', 'sects')}
    skills = config['skills']
    gear = read(HERE, 'equipment_overrides_v1')['rows']
    assert len(gear) == len(skills['gear']) == len({row['itemId'] for row in gear}) == 39
    for row in gear:
        item = one(skills['gear'], 'itemId', row['itemId'])
        assert item['slot'] == row['slot'], row['itemId']
        replace(item, 'statBonuses', row['oldBaseStats'], row['newBaseStats'])
    for key in ('realmBase', 'periodGrowth', 'layerGrowth'):
        skills.pop(key, None)

    enemies = read(HERE, 'enemy_overrides_v1')['rows']
    counts = Counter(row['category'] for row in enemies)
    assert len({row['id'] for row in enemies}) == 83
    assert counts == dict(map=44, commerce=4, forbidden=6, tower=20, arena=6, dummy=3)
    for row in enemies:
        category, context, entity_id = row['category'], row['context'], row['existingEntityId']
        if category == 'map':
            realm = one(config['map']['realms'], 'id', context['mapId'])
            kind = row['id'].split('/')[2]
            enemy = one(realm['enemies'], 'id', entity_id) if kind == 'enemy' else realm[kind]
        elif category == 'commerce':
            enemy = one(config['commerce']['floors'], 'id', context['floorId'])['guard']
        elif category in ('forbidden', 'tower'):
            enemy = one(config['trials'][category]['floors'], 'floor', context['floor'])['enemy']
        elif category == 'arena':
            enemy = one(config['trials']['arena']['projections'], 'sectId', context['sectId'])['enemy']
        else:
            enemy = one(skills['dummies'], 'id', entity_id)
        assert not entity_id or enemy['id'] == entity_id, row['id']
        assert enemy['name'] == row['entityName'], row['id']
        assert enemy['activeSkillIds'] == row['activeSkillIdsPreserved'], row['id']
        replace(enemy, 'stats', row['oldStats'], row['newStats'])

    for sect in config['sects']['sects']:
        item = next((entry for entry in skills['gear'] if entry['itemId'] == sect['giftItemId']), None)
        if item:
            stats = [(meta, item['statBonuses'][meta['id']]) for meta in skills['statMeta']
                     if meta['id'] in item['statBonuses']]
            sect['starterGiftDetail']['attributes'] = '、'.join(
                f"{meta['name']} +{value:g}" + (' 个百分点' if meta['percent'] else '')
                for meta, value in stats
            )

    for name, data in config.items():
        (CONFIG / f'{name}.json').write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n')


if __name__ == '__main__':
    main()
