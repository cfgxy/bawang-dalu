import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

from redacted_contract import FIELDS, VERSION, validate_contract


def fixture():
    def row(collection, identifier, **values):
        return {'id': identifier, **dict.fromkeys(FIELDS[collection], 'unverified'), **values}

    return {
        **dict.fromkeys(FIELDS, 'unverified'),
        'contract_version': VERSION,
        'scenarios': [row('scenarios', 'scenario-a', factions=['faction-a'], player_seats=['faction-a'],
                          month=1, initial_resources={'supply': {'status': 'verified', 'value': 0}})],
        'factions': [row('factions', 'faction-a', scenario='scenario-a', ruler='officer-a')],
        'officers': [row('officers', 'officer-a', faction='faction-a', city='city-a', expedition_unit=None)],
        'cities': [row('cities', 'city-a', faction='faction-a', stationed_officers=['officer-a']),
                   row('cities', 'city-b', faction=None)],
        'topology_nodes': [row('topology_nodes', 'node-a', node_kind='city', city='city-a'),
                           row('topology_nodes', 'node-b', node_kind='city', city='city-b')],
        'topology_edges': [row('topology_edges', 'edge-a', from_node='node-a', to_node='node-b',
                               direction='directed', return_route=['node-b', 'node-a'],
                               path_cost='not_applicable', transport_duration=1)],
        'terrain': [row('terrain', 'terrain-a', category='example')],
        'troop_types': [row('troop_types', 'type-a', terrain_costs={'terrain-a': 2})],
        'units': [row('units', 'unit-a', troop_type='type-a', terrain='terrain-a', action_flag=False)],
        'equipment': [],
        'tactics_statuses': None,
        'duels': 'not_applicable',
        'interactions_events': [row('interactions_events', 'task-a', event_key='event-a')],
        'field_specs': [row('field_specs', 'scenarios.year', type='integer', persisted=True, write_events=['task-a'])],
        'formula_cards': [row('formula_cards', 'formula-a', test_cases=['case-a', 'case-b'],
                               illegal_command=['case-a'], legal_attempt_failed=['case-b'])],
        'test_cases': [row('test_cases', 'case-a', research_question='r01'),
                       row('test_cases', 'case-b', research_question='r01')],
    }


class ContractTest(unittest.TestCase):
    def test_stable_digest_and_counts(self):
        doc = fixture()
        summary = validate_contract(doc)
        self.assertRegex(summary['sha256'], r'^[0-9a-f]{64}$')
        self.assertEqual(summary['counts']['topology_nodes'], 2)
        self.assertEqual(summary['counts']['topology_edges'], 1)
        self.assertEqual(summary['counts']['equipment'], 0)
        self.assertIsNone(summary['counts']['tactics_statuses'])
        self.assertEqual(summary['counts']['duels'], 'not_applicable')
        self.assertEqual(summary['counts']['ai_decisions'], 'unverified')
        self.assertEqual(summary['dangling_references'], 0)
        doc['cities'].reverse()
        reordered = json.loads(json.dumps(doc, sort_keys=True))
        self.assertEqual(validate_contract(reordered), summary)
        reordered['topology_edges'][0]['return_route'].reverse()
        self.assertNotEqual(validate_contract(reordered)['sha256'], summary['sha256'])

    def test_missing_meanings_and_explicit_zero_are_distinct(self):
        doc = fixture()
        results = set()
        for value in ('unverified', 'not_applicable', None, {'status': 'verified', 'value': 0}):
            doc['cities'][0]['garrison'] = value
            results.add(validate_contract(doc)['sha256'])
        self.assertEqual(len(results), 4)
        doc['cities'][0]['garrison'] = 0
        with self.assertRaisesRegex(ValueError, 'bare zero'):
            validate_contract(doc)
        doc['cities'][0]['garrison'] = None
        doc['scenarios'][0]['initial_resources']['supply'] = 0
        with self.assertRaisesRegex(ValueError, 'bare zero'):
            validate_contract(doc)

    def test_rejects_dangling_scalar_list_and_map_references(self):
        doc = fixture()
        doc['topology_edges'][0]['to_node'] = 'nonexistent-node'
        doc['formula_cards'][0]['test_cases'].append('nonexistent-case')
        doc['troop_types'][0]['terrain_costs']['nonexistent-terrain'] = 5
        with self.assertRaisesRegex(ValueError, 'dangling references:.*nonexistent-node.*nonexistent-terrain.*nonexistent-case'):
            validate_contract(doc)

    def test_rejects_reference_to_unverified_collection(self):
        doc = fixture()
        doc['cities'] = 'unverified'
        with self.assertRaisesRegex(ValueError, 'dangling references:.*cities:city-a'):
            validate_contract(doc)

    def test_rejects_unknown_fields_and_missing_required_fields(self):
        doc = fixture()
        doc['officers'][0]['raw_text'] = 'synthetic but out of contract'
        with self.assertRaisesRegex(ValueError, 'officers.*expected exactly'):
            validate_contract(doc)
        del doc['officers'][0]['raw_text']
        del doc['officers'][0]['experience']
        with self.assertRaisesRegex(ValueError, 'officers.*expected exactly'):
            validate_contract(doc)

    def test_rejects_nonredacted_values_and_bad_domain_types(self):
        doc = fixture()
        for field, value in (('status', 'Full arbitrary text.'), ('experience', False), ('experience', -1),
                             ('experience', {'status': 'verified', 'value': False})):
            with self.subTest(field=field, value=value):
                original = doc['officers'][0][field]
                doc['officers'][0][field] = value
                with self.assertRaisesRegex(ValueError, 'invalid value'):
                    validate_contract(doc)
                doc['officers'][0][field] = original
        doc['scenarios'][0]['month'] = 13
        with self.assertRaisesRegex(ValueError, 'month'):
            validate_contract(doc)

    def test_rejects_duplicate_ids_and_stationed_expedition_conflict(self):
        doc = fixture()
        doc['cities'].append(doc['cities'][0].copy())
        with self.assertRaisesRegex(ValueError, 'duplicate id'):
            validate_contract(doc)
        doc['cities'].pop()
        doc['units'][0]['officers'] = ['officer-a']
        with self.assertRaisesRegex(ValueError, 'both stationed and on expedition'):
            validate_contract(doc)

    def test_rejects_same_test_id_for_illegal_and_legal_failure(self):
        doc = fixture()
        doc['formula_cards'][0]['legal_attempt_failed'] = ['case-a']
        with self.assertRaisesRegex(ValueError, 'separate test IDs'):
            validate_contract(doc)

    def test_cli_reports_success_or_parse_failure(self):
        cli = Path(__file__).with_name('rom_extractor.py')
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / 'fixture.json'

            def run(content):
                path.write_text(content, encoding='utf-8')
                return subprocess.run([sys.executable, str(cli), 'validate-contract', str(path)],
                                      capture_output=True, text=True)

            doc = fixture()
            result = run(json.dumps(doc))
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout), validate_contract(doc))
            for content, error in (('{"field":1,"field":2}', 'duplicate object key'),
                                   ('{"field":NaN}', 'non-JSON numeric constant'), ('{', 'Expecting')):
                with self.subTest(content=content):
                    result = run(content)
                    self.assertEqual(result.returncode, 1)
                    self.assertEqual(result.stdout, '')
                    self.assertIn(error, result.stderr)


if __name__ == '__main__':
    unittest.main()
