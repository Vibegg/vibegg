"""Record a local benchmark event stream or export a sealed round."""
import argparse
import json
import os
import sys
import time
from pathlib import Path
from tempfile import TemporaryDirectory

from metrics import HEADER, fold, validate_event, validate_header
from workbook import SETUP, write_workbook


def unique(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError('duplicate JSON key')
    return result


def parse(text):
    obj = json.loads(text, object_pairs_hook=unique)
    if not isinstance(obj, dict):
        raise ValueError('expected a JSON object')
    return obj


def save(path, data):
    with path.open('x', encoding='utf-8') as file:
        json.dump(data, file, ensure_ascii=False, indent=2)
        file.write('\n')


def record(stream, directory):
    header = parse(stream.readline())
    validate_header(header)
    directory.mkdir(mode=0o700, parents=True, exist_ok=False)
    save(directory / 'run.json', header)
    seen = {}
    start = None
    with (directory / 'events.jsonl').open('x', encoding='utf-8') as log:
        for line in stream:
            now = time.monotonic_ns()
            event = parse(line)
            if 'ms' in event:
                raise ValueError('record expects live events without timestamps')
            if start is None:
                if event.get('type') != 'run.start':
                    raise ValueError('first event must be run.start')
                start = now
            previous = seen.get(event['id']) if isinstance(event.get('id'), str) else None
            event['ms'] = previous['ms'] if previous else (now - start) // 1_000_000
            validate_event(event)
            if previous is not None:
                if event != previous:
                    raise ValueError('conflicting event id')
                continue
            seen[event['id']] = event
            if event['type'] == 'run.seal':
                row = fold(dict(header, events=list(seen.values())))
            log.write(json.dumps(event, separators=(',', ':')) + '\n')
            log.flush()
            os.fsync(log.fileno())
            if event['type'] == 'run.seal':
                save(directory / 'report.json', row)
                return row
    raise ValueError('stream ended before run.seal, partial log retained')


def load_run(path):
    if path.is_dir():
        run = parse((path / 'run.json').read_text(encoding='utf-8'))
        with (path / 'events.jsonl').open(encoding='utf-8') as file:
            run['events'] = [parse(line) for line in file]
    else:
        run = parse(path.read_text(encoding='utf-8'))
        if run.get('synthetic') is True:
            run.pop('expected', None)
    if not isinstance(run.get('events'), list):
        raise ValueError('expected events array')
    validate_header({k: v for k, v in run.items() if k != 'events'})
    return run


def export(paths, destination, synthetic=False, setup=None):
    if destination.exists() or destination.is_symlink():
        raise FileExistsError('choose a new output directory')
    setup = setup or {}
    if set(setup) - set(SETUP) or any(
            not isinstance(v, str) or not v.replace('\u200c', '').isprintable()
            or len(v) > 256 for v in setup.values()):
        raise ValueError('invalid setup fields')
    runs = [load_run(p) for p in paths]
    if not runs or len({r['round'] for r in runs}) != 1 or any(r['synthetic'] != synthetic for r in runs):
        raise ValueError('provide one round with matching --synthetic mode')
    names = {r['runId'].lower() for r in runs}
    if len(names) != len(runs):
        raise ValueError('duplicate runId')
    controls = {}
    rows = []
    panels = []
    for run in runs:
        ids = set(run['controls'])
        if controls.setdefault(run['task'], ids) != ids:
            raise ValueError('controls differ within a pair')
        row = fold(run)
        if run['task'] == 'T2':
            panels.append({e['rater'] for e in run['events'] if e['type'] == 'feel'})
        rows.append(row)
    if len(panels) != 2 or panels[0] != panels[1] or any(
            row['Task'] == 'T2' and row['Feel'] is None for row in rows):
        for row in rows:
            if row['Feel'] is not None:
                row['Feel'] = None
                row['Evidence'] += ' | Feel=unpaired_panel'

    summary = {'round': runs[0]['round'], 'synthetic': synthetic, 'setup': setup}
    for arm in ('Phaser', 'Vibegg'):
        changes = [r for r in rows if r['Arm'] == arm and r['Task'] != 'B0']
        summary[arm] = {
            'changes': len(changes),
            'falsePass': sum(' | FALSE_PASS' in r['Evidence'] for r in changes),
            'coverage': {k: sum(r[k] is not None for r in changes) for k in rows[0]
                         if k not in ('Task', 'Arm', 'Order', 'Evidence', 'PlayableSec')},
        }
    summary['runs'] = [r['runId'] for r in runs]
    label = ('SYNTHETIC ' if synthetic else '') + summary['round']
    destination.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=destination.parent) as temp:
        stage = Path(temp)
        write_workbook(stage / 'benchmark.xlsx', label, setup, rows)
        save(stage / 'summary.json', summary)
        for run, row in zip(runs, rows):
            folder = stage / run['runId']
            folder.mkdir()
            save(folder / 'report.json', row)
            save(folder / 'run.json', {k: run[k] for k in sorted(HEADER)})
            with (folder / 'events.jsonl').open('x', encoding='utf-8') as log:
                for event in run['events']:
                    log.write(json.dumps(event, separators=(',', ':')) + '\n')
        stage.rename(destination)
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest='command', required=True)
    live = commands.add_parser('record', help='read header and live events as JSON lines from stdin')
    live.add_argument('directory', type=Path)
    batch = commands.add_parser('export', help='recompute rows and create a fresh round directory')
    batch.add_argument('directory', type=Path)
    batch.add_argument('runs', nargs='+', type=Path, help='sealed JSON files or record directories')
    batch.add_argument('--synthetic', action='store_true', help='accept synthetic runs only')
    batch.add_argument('--setup', type=Path, help='round metadata JSON')
    args = parser.parse_args()
    try:
        if args.command == 'record':
            result = record(sys.stdin, args.directory)
        else:
            setup = parse(args.setup.read_text(encoding='utf-8')) if args.setup else {}
            result = export(args.runs, args.directory, args.synthetic, setup)
        print(json.dumps(result, indent=2))
    except (ValueError, OSError) as exc:
        parser.exit(1, f'collector: {exc}\n')


if __name__ == '__main__':
    main()
