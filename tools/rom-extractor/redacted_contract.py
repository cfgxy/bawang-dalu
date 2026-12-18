"""Versioned, redacted M1 section 3 interchange contract (not a game schema)."""

from hashlib import sha256
import json
import re


VERSION = 'm1-redacted-v1'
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


def validate_contract(manifest):
    require_keys(manifest, {'contract_version', *FIELDS}, 'manifest')
    if manifest['contract_version'] != VERSION:
        raise ValueError(f'expected contract_version {VERSION}')
    normalized = {'contract_version': VERSION}
    ids = {}
    references = []
    stationed, on_expedition = set(), set()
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
            require_keys(row, {'id', *fields}, loc)
            identifier = row['id']
            valid_id = token(identifier)
            if name == 'field_specs' and isinstance(identifier, str):
                domain, _, field = identifier.partition('.')
                valid_id = field in FIELDS.get(domain, {})
            if not valid_id or identifier in ids[name]:
                raise ValueError(f'{loc}: invalid or duplicate id')
            ids[name].add(identifier)
            for field, kind in fields.items():
                validate_value(row[field], kind, f'{loc}.{field}', references)
            if name == 'officers':
                if not missing(row['city']):
                    stationed.add(identifier)
                if not missing(row['expedition_unit']):
                    on_expedition.add(identifier)
            if name == 'cities' and not missing(row['stationed_officers']):
                stationed.update(key for key in row['stationed_officers'] if not missing(key))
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
    canonical = json.dumps(normalized, sort_keys=True, separators=(',', ':'), ensure_ascii=True)
    return {'contract_version': VERSION, 'counts': counts, 'dangling_references': 0,
            'sha256': sha256(canonical.encode('ascii')).hexdigest()}
