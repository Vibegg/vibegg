import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from collect import export, record
from workbook import NS, TEMPLATE


class CollectorTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.out = self.root / 'out'
        self.fixture = TEMPLATE.with_name('collection-example.json')
        self.run = json.loads(self.fixture.read_text())
        self.expected = self.run.pop('expected')
        self.events = self.run.pop('events')

    def stream(self):
        lines = [self.run] + [{k: v for k, v in e.items() if k != 'ms'} for e in self.events]
        return io.StringIO(''.join(json.dumps(obj) + '\n' for obj in lines))

    def test_live_stream_resists_duplicates_and_replays_without_trusting_report(self):
        self.events.insert(5, self.events[4])
        capture = self.root / 'capture'
        with patch('collect.time.monotonic_ns', side_effect=[e['ms'] * 10**6 for e in self.events]):
            self.assertEqual(record(self.stream(), capture), self.expected)
        self.assertEqual(len((capture / 'events.jsonl').read_text().splitlines()), len(self.events) - 1)
        (capture / 'report.json').write_text('{}')
        summary = export([capture], self.out, synthetic=True)
        self.assertEqual(summary['Vibegg']['falsePass'], 1)
        self.assertEqual(summary['Vibegg']['coverage']['Cost'], 0)
        self.assertEqual(json.loads((self.out / self.run['runId'] / 'report.json').read_text()), self.expected)

    def test_partial_run_has_no_result(self):
        self.events.pop()
        with self.assertRaises(ValueError):
            record(self.stream(), self.out)
        self.assertTrue((self.out / 'events.jsonl').exists())
        self.assertFalse((self.out / 'report.json').exists())
        with self.assertRaises(ValueError):
            export([self.out], self.root / 'partial', synthetic=True)

    def test_do_not_persist_free_text(self):
        self.events[1]['prompt'] = 'PRIVATE'
        with self.assertRaises(ValueError):
            record(self.stream(), self.out)
        self.assertNotIn('PRIVATE', (self.out / 'events.jsonl').read_text())

    def test_workbook_repeatable_and_template_intact(self):
        template = TEMPLATE.read_bytes()
        for directory in (self.out, self.root / 'second'):
            export([self.fixture], directory, synthetic=True, setup={'model': '=1+2'})
        file = self.out / 'benchmark.xlsx'
        self.assertEqual(template, TEMPLATE.read_bytes())
        self.assertEqual(file.read_bytes(), (self.root / 'second/benchmark.xlsx').read_bytes())
        with ZipFile(file) as z, ZipFile(TEMPLATE) as original:
            for name in ('xl/worksheets/sheet1.xml', 'xl/worksheets/sheet4.xml'):
                self.assertEqual(z.read(name), original.read(name))
            def cell(sheet, ref):
                root = ET.fromstring(z.read(f'xl/worksheets/sheet{sheet}.xml'))
                return root.find(f'.//{NS}c[@r="{ref}"]')
            self.assertEqual(cell(2, 'B5').get('t'), 'inlineStr')
            self.assertEqual(''.join(cell(3, 'D11').itertext()), 'RETRY')
            self.assertEqual(cell(3, 'F11').findtext(NS + 'v'), '4.5')
            self.assertEqual(cell(3, 'M11').findtext(NS + 'v'), '0')
            for ref in ('D10', 'J11', 'N11', 'O11', 'P11'):
                self.assertEqual(len(cell(3, ref)), 0)

    def test_synthetic_isolation_duplicate_rows_bad_order_and_overwrite(self):
        other = self.root / 'other.json'
        self.run['runId'] = 'other'
        for order in (1, 2):
            other.write_text(json.dumps(dict(self.run, order=order, events=self.events)))
            with self.assertRaises(ValueError):
                export([self.fixture, other] if order == 1 else [other], self.out, synthetic=True)
            self.assertFalse(self.out.exists())
        with self.assertRaises(ValueError):
            export([self.fixture], self.out)
        self.out.mkdir()
        with self.assertRaises(FileExistsError):
            export([self.fixture], self.out, synthetic=True)

    def test_panel_scores_require_matching_raters(self):
        paths = []
        for arm, order in [('Phaser', 1), ('Vibegg', 2)]:
            run = dict(self.run, task='T2', arm=arm, order=order, runId=arm)
            ratings = [dict(id=f'f{i+2}', type='feel', rater=r, score=i+2, ms=35000)
                       for i, r in enumerate(['a', 'b', arm])]
            paths.append(self.root / f'{arm}.json')
            paths[-1].write_text(json.dumps(dict(run, events=self.events[:-1]+ratings+self.events[-1:])))
        export(paths, self.out, synthetic=True)
        for arm in ('Phaser', 'Vibegg'):
            row = json.loads((self.out / arm / 'report.json').read_text())
            self.assertIsNone(row['Feel'])
            self.assertIn('unpaired_panel', row['Evidence'])

    def test_cli_examples_and_timing_boundaries(self):
        collector = Path(__file__).with_name('collect.py')
        lines = collector.with_name('README.md').read_text().split("<<'JSONL'\n")[1].split('\nJSONL')[0]
        capture = self.root / 'live'
        result = subprocess.run([sys.executable, collector, 'record', capture],
                                input=lines, text=True, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        row = json.loads(result.stdout)
        self.assertEqual(row['Result'], 'FIRST')
        for metric in ('ReadBytes', 'Cost', 'Fresh', 'Interventions', 'EditedLines', 'FeedbackSec'):
            self.assertIsNone(row[metric])
        report = subprocess.run([sys.executable, collector, 'export', self.out, capture, '--synthetic'],
                                text=True, capture_output=True)
        self.assertEqual(report.returncode, 0, report.stderr)
        self.assertEqual(json.loads(report.stdout)['Vibegg']['changes'], 1)

    def test_build_from_zero_without_prior_controls_and_retried_start(self):
        self.run.update(task='B0', runId='demo-B0-Vibegg', order=2, controls=[])
        for event in self.events:
            if event['type'] == 'verdict':
                event['controls'] = {}
        self.events.insert(1, dict(self.events[0], ms=10))
        self.events.insert(3, dict(type='playable', id='motion', ms=7500))
        capture = self.root / 'capture'
        with patch('collect.time.monotonic_ns', side_effect=[e['ms'] * 10**6 for e in self.events]):
            row = record(self.stream(), capture)
        self.assertEqual(row['PlayableSec'], 7.5)
        self.assertIsNone(row['Regressions'])
        summary = export([capture], self.out, synthetic=True)
        self.assertEqual(summary['Vibegg']['changes'], 0)
        self.run.update(task='T3')
        with self.assertRaises(ValueError):
            record(self.stream(), self.root / 'bad')
