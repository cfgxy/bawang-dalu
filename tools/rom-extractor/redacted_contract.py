"""Versioned, redacted M1 section 3 interchange contract (not a game schema)."""

from hashlib import sha256
import json
import re


VERSION = 'm1-redacted-v1'
BATCH1 = 'batch-1b'
STATUS = ('unverified', 'not_applicable')
TOKEN = re.compile(r'[a-z][a-z0-9_-]{0,63}')

# Fields default to symbolic, redacted keys. Explicit type suffixes: @collection
# (reference), [] (list), {keytype} (map, with token keys by default),
# int (nonnegative), signed, month, bool, and a|b (enum).
SCHEMA = {
    # 剧本/势力
    'scenarios': 'scenario_version rule_version year:int month:month phase factions:@factions[] '
                 'player_seats:@factions[] initial_resources:int{} victory_predicates:[] defeat_predicates:[] '
                 'action_allowance:int phase_order:[] event_conflicts:[]',
    'factions': 'scenario:@scenarios ruler:@officers successors:@officers[] diplomatic_relations:{@factions}',
    # 武将/人事 and 城池/经济
    'officers': 'faction:@factions city:@cities expedition_unit:@units status base_attributes:int{} '
                'temporary_attributes:signed{} experience:int level:int loyalty:int stamina:int '
                'troop_limit:int troop_type:@troop_types equipment_slots:[] skill_conditions:[]',
    'cities': 'faction:@factions stationed_officers:@officers[] population:int construction:int '
              'inventory:int{} garrison:int defense:int production_cycle:int disaster_status',
    # 拓扑/运输
    'topology_nodes': 'node_kind city:@cities',
    'topology_edges': 'from_node:@topology_nodes to_node:@topology_nodes direction:directed|bidirectional '
                      'passage_conditions:[] transport_duration:int path_cost:int blockade '
                      'return_route:@topology_nodes[] return_conditions:[]',
    # 战场/兵种
    'terrain': 'category occupied_by:@units adjacent:@terrain[]',
    'troop_types': 'category terrain_costs:int{@terrain}',
    'units': 'troop_type:@troop_types officers:@officers[] terrain:@terrain '
             'movement_budget:int attack_range:int wounded:int action_flag:bool',
    # 装备/宝物、计谋/状态、单挑
    'equipment': 'type slot holder:@officers restrictions:[] unique:bool modifier_categories:[] transfer_reason',
    'tactics_statuses': 'category source visible_targets:[] distance:int cost:int{} success_check duration:int '
                        'mutual_exclusions:@tactics_statuses[] removal_conditions:[]',
    'duels': 'participants:@officers[] eligibility:[] choices:[] stamina:int{} '
             'equipment_effects:[] exit_conditions:[] post_combat_status',
    # AI and 交互与事件 (keys only, no UI strings or assets)
    'ai_decisions': 'phase visible_information:[] legal_candidate_categories:[] '
                    'goal tradeoff_factors:[] tie_break_order:[] stop_reason',
    'interactions_events': 'entry role_permissions:[] prerequisites:[] required_information:[] '
                           'available_actions:[] disabled_reasons:[] confirmation cancellation return_focus '
                           'event_key priority:int trigger_frequency audiovisual_context skippable:bool',
    # 横向字段、公式卡、验收证据索引
    'field_specs': 'definition type unit legal_domain missing_semantics cardinality '
                   'mutability:static|mutable|derived phase visible_to:[] read_events:@interactions_events[] '
                   'write_events:@interactions_events[] mode:classic|modernized|both persisted:bool '
                   'evidence_level case_id review_result',
    'formula_cards': 'inputs:[] preconditions:[] outputs:[] side_effects:[] order:[] rounding bounds '
                     'probability_basis failure_cost:int{} exceptions:[] mode_differences:[] '
                     'test_cases:@test_cases[] illegal_command:@test_cases[] legal_attempt_failed:@test_cases[]',
    'test_cases': 'research_question:r01|r02|r03|r04|r05|r06|r07|r08 branch '
                  'evidence_level review_result',
}
FIELDS = {name: dict(spec.partition(':')[::2] for spec in specs.split()) for name, specs in SCHEMA.items()}

# Batch-1b extends (rather than invalidates) earlier v1 manifests.
BATCH_FIELDS = {
    'officers': {'appearance_city': '@cities', 'appearance_year': 'int'},
    'cities': {'production_indices': 'int{}', 'event_cooldown': 'int'},
    'factions': {'initial_control': '', 'capital': '@cities'},
    'tactics_statuses': {'availability_profiles': 'int{}'},
    'terrain': {'tile_codes': 'int[]', 'battle_category': '@terrain'},
}


def missing(value):
    return value is None or value in STATUS


def token(value):
    return isinstance(value, str) and not missing(value) and TOKEN.fullmatch(value) is not None


def require_keys(obj, keys, location):
    if not isinstance(obj, dict) or obj.keys() != keys:
        raise ValueError(f'{location}: expected exactly these fields: {", ".join(sorted(keys))}')


def validate_value(value, kind, location, references):
    if missing(value):
        return
    if kind.endswith('[]') and isinstance(value, list):
        for i, item in enumerate(value):
            validate_value(item, kind[:-2], f'{location}[{i}]', references)
        return
    if kind.endswith('}') and isinstance(value, dict):
        item_kind, key_kind = kind[:-1].split('{', 1)
        for key, item in value.items():
            if not token(key):
                raise ValueError(f'{location}: expected symbolic map keys')
            validate_value(key, key_kind, f'{location}.{key} (key)', references)
            validate_value(item, item_kind, f'{location}.{key}', references)
        return
    if kind.startswith('@') and token(value) and kind[1:] in FIELDS:
        references.append((kind[1:], value, location))
        return
    if not kind and token(value):
        return
    if '|' in kind and value in kind.split('|'):
        return
    if kind == 'bool' and type(value) is bool:
        return
    if kind == 'month' and type(value) is int and 1 <= value <= 12:
        return
    if kind in ('int', 'signed'):
        if type(value) is int and (value > 0 or (kind == 'signed' and value < 0)):
            return
        if value == {'status': 'verified', 'value': 0} and type(value['value']) is int:
            return
    if type(value) is int and value == 0:
        raise ValueError(f'{location}: bare zero is ambiguous; use a missing status or an explicitly verified zero')
    raise ValueError(f'{location}: invalid value (expected {kind or "redacted symbolic key"})')


def unique_keys(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError('duplicate object key')
    return obj


def load_contract(path):
    def reject_constant(_):
        raise ValueError('non-JSON numeric constant')

    with path.open(encoding='utf-8') as stream:
        return json.load(stream, object_pairs_hook=unique_keys, parse_constant=reject_constant)


def _check_batch1(manifest):
    kinds = {'cities': 'city', 'officers': 'officer', 'factions': 'faction', 'topology_nodes': 'node',
             'topology_edges': 'edge', 'tactics_statuses': 'tactic', 'terrain': 'terrain'}
    for collection in FIELDS.keys() - kinds.keys() - {'scenarios'}:
        if manifest[collection] != 'unverified':
            raise ValueError(f'{collection}: not substantiated by batch-1b')
    tables = {}
    for collection, prefix in kinds.items():
        rows = manifest[collection]
        if not isinstance(rows, list) or not rows:
            raise ValueError(f'batch-1b requires a nonempty {collection} collection')
        tables[collection] = {row['id']: row for row in rows}
        if set(tables[collection]) != {f'{prefix}-{i:03d}' for i in range(1, len(rows) + 1)}:
            raise ValueError(f'{collection}: expected consecutive anonymous IDs')
        if any(not set(BATCH_FIELDS.get(collection, {})) <= row.keys() for row in rows):
            raise ValueError(f'{collection}: missing batch-1b fields')

    scenarios = manifest['scenarios']
    if not isinstance(scenarios, list) or len(scenarios) != 1:
        raise ValueError('batch-1b requires one initial scenario')
    scenario = scenarios[0]
    year, month = scenario['year'], scenario['month']
    if (scenario['scenario_version'] != BATCH1 or type(year) is not int or not 100 <= year <= 355 or
            type(month) is not int or scenario['id'] != f'scenario-{year:03d}-{month:02d}'):
        raise ValueError('invalid batch-1b scenario date or ID')
    factions = tables['factions']
    for field in ('factions', 'player_seats'):
        value = scenario[field]
        if not isinstance(value, list) or len(value) != len(factions) or any(not token(x) for x in value) or set(value) != factions.keys():
            raise ValueError(f'scenario {field} must list each faction exactly once')

    def bounded(value, lower, upper, location):
        if value == {'status': 'verified', 'value': 0}:
            value = 0
        if type(value) is not int or not lower <= value <= upper:
            raise ValueError(f'{location}: outside verified batch-1b domain')
        return value

    station = {}
    for city in tables['cities'].values():
        owner, roster = city['faction'], city['stationed_officers']
        if owner is not None and not token(owner):
            raise ValueError('city faction must be a known faction or null for neutral')
        if not isinstance(roster, list) or len(roster) > 10 or not all(map(token, roster)):
            raise ValueError('invalid initial city roster')
        if owner is None and roster:
            raise ValueError('neutral city has stationed officers')
        for officer in roster:
            if officer in station:
                raise ValueError('duplicate stationed officer')
            station[officer] = (city['id'], owner)
        bounded(city['population'], 0, 0x7fff, 'city population scalar')
        bounded(city['event_cooldown'], 0, 255, 'city event cooldown')
        require_keys(city['inventory'], {'money', 'food', 'trade-stock'}, 'city inventory')
        require_keys(city['production_indices'], {'money', 'food'}, 'city production indices')
        for key, value in city['inventory'].items():
            bounded(value, 0, 99 if key == 'trade-stock' else 9999, 'city inventory')
        for value in city['production_indices'].values():
            bounded(value, 0, 0x03ff, 'city production index')

    schedule_counts = {}
    for identifier, officer in tables['officers'].items():
        stationed = identifier in station
        flag = officer['status']
        if flag != ('stationed' if stationed else 'inactive') or officer['expedition_unit'] is not None:
            raise ValueError('officer initial status conflicts with city roster')
        if (officer['city'], officer['faction']) != station.get(identifier, (None, None)):
            raise ValueError('officer city or faction disagrees with initial roster')
        attrs = officer['base_attributes']
        require_keys(attrs, {'attribute-001', 'attribute-002', 'attribute-003', 'attribute-004', 'attribute-005',
                             'reserved-006', 'word-001', 'word-002', 'byte-011', 'byte-012'}, 'officer base attributes')
        for index in range(1, 6):
            bounded(attrs[f'attribute-{index:03d}'], 8, 100, 'officer attribute')
        bounded(attrs['reserved-006'], 0, 0, 'officer reserved byte')
        for field, allowed in OFFICER_WORDS.items():
            if bounded(attrs[field], 0, max(allowed), field) not in allowed:
                raise ValueError('officer word outside verified domain')
        bounded(attrs['byte-011'], 0, 181, 'officer trailing scalar')
        if bounded(attrs['byte-012'], 1, 70, 'officer state byte') & 3 != (2 if stationed else 1):
            raise ValueError('officer state bits disagree with initial roster')
        appearance_city, appearance_year = officer['appearance_city'], officer['appearance_year']
        if appearance_city is None and appearance_year is None:
            continue
        if stationed or not token(appearance_city):
            raise ValueError('officer appearance schedule conflicts with initial roster or city')
        bounded(appearance_year, max(year, 189), 210, 'officer appearance year')
        schedule_counts[appearance_city] = schedule_counts.get(appearance_city, 0) + 1
    if schedule_counts.keys() != tables['cities'].keys() or max(schedule_counts.values()) > 10:
        raise ValueError('appearance schedule must contain 1..10 entries per city')

    for faction in factions.values():
        ruler = faction['ruler']
        if (faction['scenario'] != scenario['id'] or faction['initial_control'] != 'unselected' or
                not token(ruler) or station.get(ruler, (None, None))[1] != faction['id']):
            raise ValueError('faction ruler, control state or scenario link conflicts with initial roster')
        capital = faction['capital']
        if not missing(capital) and tables['cities'][capital]['faction'] != faction['id']:
            raise ValueError('faction capital is not a city it owns')

    nodes = tables['topology_nodes']
    if (any(row['node_kind'] != 'city' or row['city'] != 'city-' + row['id'][5:] for row in nodes.values()) or
            len(nodes) != len(tables['cities'])):
        raise ValueError('topology nodes must cover the city indices exactly')
    neighbors = {identifier: set() for identifier in nodes}
    for edge in tables['topology_edges'].values():
        a, b = edge['from_node'], edge['to_node']
        if a not in nodes or b not in nodes or a == b or b in neighbors[a] or edge['direction'] != 'bidirectional':
            raise ValueError('topology requires unique bidirectional edges between distinct nodes')
        neighbors[a].add(b)
        neighbors[b].add(a)
    if any(len(conn) >= 8 for conn in neighbors.values()):
        raise ValueError('topology degree exceeds the sentinel-terminated record capacity')
    seen, pending = set(), [next(iter(nodes))]
    while pending:
        node = pending.pop()
        if node not in seen:
            seen.add(node)
            pending.extend(neighbors[node] - seen)
    if seen != nodes.keys():
        raise ValueError('topology adjacency is disconnected')

    tactics = tables['tactics_statuses']
    if len(tactics) != 16:
        raise ValueError('tactics must cover the four-bit dispatch domain')
    all_profiles = {}
    for tactic in tactics.values():
        profiles = tactic['availability_profiles']
        if (tactic['category'] != 'tactic' or not isinstance(profiles, dict) or not profiles or
                any(not re.fullmatch(r'profile-[0-9]{3}', p) for p in profiles)):
            raise ValueError('invalid tactic eligibility profiles')
        for profile, slot in profiles.items():
            all_profiles.setdefault(profile, []).append(bounded(slot, 1, len(tactics), 'tactic menu slot'))
    if all_profiles.keys() != {f'profile-{i:03d}' for i in range(1, len(all_profiles) + 1)}:
        raise ValueError('eligibility profile IDs must be consecutive')
    if any(sorted(slots) != list(range(1, len(slots) + 1)) for slots in all_profiles.values()):
        raise ValueError('eligibility profile slots must be unique and consecutive')

    covered = set()
    for row in tables['terrain'].values():
        index = int(row['id'][8:]) - 1
        codes = row['tile_codes']
        expected = row['id'] if index < 6 else 'terrain-003'
        if row['category'] != 'tile-class' or row['battle_category'] != expected or not isinstance(codes, list) or not codes:
            raise ValueError('invalid terrain lookup class or battle fallback')
        for code in codes:
            code = bounded(code, 0, 127, 'terrain tile lookup code')
            if code in covered:
                raise ValueError('duplicate terrain tile lookup code')
            covered.add(code)
    if covered != set(range(128)) or len(tables['terrain']) < 6:
        raise ValueError('terrain lookup classes do not cover the tile code domain')


OFFICER_WORDS = {'word-001': {0, 1000, 2000, 3500, 5000},
                 'word-002': {0, 200, 300, 500, 700, 800, 1000}}


def validate_contract(manifest):
    require_keys(manifest, {'contract_version', *FIELDS}, 'manifest')
    if manifest['contract_version'] != VERSION:
        raise ValueError(f'expected contract_version {VERSION}')
    normalized = {'contract_version': VERSION}
    ids = {}
    references = []
    stationed, on_expedition = set(), set()
    roster_ids = set()
    batch = False
    counts = {}
    for name, fields in FIELDS.items():
        records = manifest[name]
        ids[name] = set()
        if missing(records):
            normalized[name] = counts[name] = records
            continue
        if not isinstance(records, list):
            raise ValueError(f'{name}: expected list of records or a missing status')
        for i, row in enumerate(records):
            loc = f'{name}[{i}]'
            extensions = BATCH_FIELDS.get(name, {})
            present = {key: kind for key, kind in extensions.items() if isinstance(row, dict) and key in row}
            require_keys(row, {'id', *fields, *present}, loc)
            batch |= bool(present) or (name == 'scenarios' and row['scenario_version'] == BATCH1)
            identifier = row['id']
            valid_id = token(identifier)
            if name == 'field_specs' and isinstance(identifier, str):
                domain, _, field = identifier.partition('.')
                valid_id = field in FIELDS.get(domain, {}) or field in BATCH_FIELDS.get(domain, {})
            if not valid_id or identifier in ids[name]:
                raise ValueError(f'{loc}: invalid or duplicate id')
            ids[name].add(identifier)
            for field, kind in {**fields, **present}.items():
                validate_value(row[field], kind, f'{loc}.{field}', references)
            if name == 'officers':
                if not missing(row['city']):
                    stationed.add(identifier)
                if not missing(row['expedition_unit']):
                    on_expedition.add(identifier)
            if name == 'cities' and not missing(row['stationed_officers']):
                for key in row['stationed_officers']:
                    if missing(key):
                        continue
                    if key in roster_ids:
                        raise ValueError('duplicate stationed officer')
                    roster_ids.add(key)
                    stationed.add(key)
            if name == 'units' and not missing(row['officers']):
                on_expedition.update(key for key in row['officers'] if not missing(key))
            if name == 'formula_cards':
                illegal, failed = row['illegal_command'], row['legal_attempt_failed']
                if isinstance(illegal, list) and isinstance(failed, list):
                    known_illegal = {key for key in illegal if not missing(key)}
                    if any(key in known_illegal for key in failed):
                        raise ValueError(f'{loc}: illegal command and legal attempt failure need separate test IDs')
        counts[name] = len(records)
        normalized[name] = sorted(records, key=lambda row: row['id'])
    dangling = [f'{loc} -> {target}:{key}' for target, key, loc in references if key not in ids[target]]
    if dangling:
        raise ValueError('dangling references: ' + '; '.join(dangling))
    if conflicts := stationed & on_expedition:
        raise ValueError('officers both stationed and on expedition: ' + ', '.join(sorted(conflicts)))
    if batch:
        _check_batch1(manifest)
    canonical = json.dumps(normalized, sort_keys=True, separators=(',', ':'), ensure_ascii=True)
    return {'contract_version': VERSION, 'counts': counts, 'dangling_references': 0,
            'sha256': sha256(canonical.encode('ascii')).hexdigest()}
