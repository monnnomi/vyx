from contextlib import closing
from datetime import datetime
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from snapshot import Report, UTC, n8n_active, publish


class SnapshotTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name).resolve()
        self.at = '2026-12-14T19:00:00Z'  # Start of December 15 in Yekaterinburg
        self.now = datetime(2026, 12, 15, 5, tzinfo=UTC)
        self.news = self.root / 'private/vyx-news-luna'
        self.news.mkdir(parents=True)
        (self.root / 'vyx-news-luna').symlink_to(self.news)
        self.features = self.root / 'vyx-features'
        self.features.mkdir()
        self.log = self.features / 'decisions.jsonl'
        self.log.touch()
        self.queue = self.root / 'vyx-editorial-queue'
        self.queue.mkdir()
        self.published = self.root / 'vyx-feature-publish'
        self.published.mkdir()
        self.inbox = self.root / 'vyx-news-inbox'
        self.inbox.mkdir()
        self.object(self.inbox / 'inbox.json', review=['PRIVATE'], generated=self.at)
        for folder in (self.news, self.features):
            with closing(sqlite3.connect(folder / 'budget.sqlite')) as db:
                db.execute('create table calls(day,units,actual,role)')
                db.executemany('insert into calls values (?,98765,?,?)', [
                    ('2026-12-14', 400, 'sol'), ('2026-12-15', 120, 'astra'),
                    ('2026-12-15', None, 'sol'), ('2026-12-15', 56000, 'luna'),
                    ('2026-12-08', 5000, 'astra'), ('2026-12-09', 50, 'astra')])
                db.commit()

    def object(self, path, **fields):
        path.write_text(json.dumps(fields))
        ts = self.now.timestamp() - 12
        os.utime(path, (ts, ts))

    def test_english_translations_count_toward_sol_only(self):
        before = self.snapshot()
        folder = self.root / 'vyx-english'
        folder.mkdir()
        with closing(sqlite3.connect(folder / 'budget.sqlite')) as db:
            db.execute("CREATE TABLE calls(day,units,actual,role)")
            db.execute("INSERT INTO calls VALUES ('2026-12-15',2000,840,'sol')")
            db.commit()
        after = self.snapshot()
        for key in ('today', 'week'):
            self.assertEqual(after[key]['sol']['tokens'], before[key]['sol']['tokens'] + 840)
            self.assertEqual(after[key]['astra'], before[key]['astra'])
            self.assertEqual(after[key]['news'], before[key]['news'])

    def snapshot(self):
        return Report(self.now).snapshot(self.root, True)

    def test_calendar_usage_only_real_values(self):
        db = self.news / 'budget.sqlite'
        prior = (db.read_bytes(), db.stat().st_mtime_ns)
        report = self.snapshot()
        self.assertFalse(report['partial'])
        self.assertEqual(report['today']['astra'], dict(tokens=240, requests=2, missing=0, days=1))
        self.assertEqual(report['week']['astra']['tokens'], 340)
        self.assertEqual(report['today']['sol'], dict(tokens=0, requests=2, missing=2, days=1))
        self.assertEqual(report['week']['sol'], dict(tokens=800, requests=4, missing=2, days=2))
        self.assertEqual(prior, (db.read_bytes(), db.stat().st_mtime_ns))
        self.assertEqual(report['inbox'], 1)
        self.assertEqual(report['lastScanAt'], self.at)

    def test_verified_only_and_deduplication(self):
        for kind, at in [('guide', self.at), ('review', '2026-12-14T18:59:59Z')]:
            self.object(self.published / (kind+'-one.json'), status='verified', publishedAt=at)
        self.object(self.published / 'result.json', status='verified', publishedAt=self.at)
        self.object(self.queue / 'one.json', status='verified', publishedAt=self.at)
        self.object(self.queue / 'two.json', status='scheduled', publishedAt=self.at)
        self.object(self.queue / 'three.json', status='verified', publishedAt='2026-12-16T08:00:00Z')
        for n, state in enumerate(['skip', 'checked', 'hold']):
            folder = self.news / (str(n) * 20)
            folder.mkdir()
            self.object(folder / 'source.json', text='PRIVATE')
            self.object(folder / 'result.json', status=state, code='evidence', reason='PRIVATE',
                        review={'visual': False}, time=self.at)
        with self.log.open('w') as stream:
            for n, events in enumerate([['started','transient','rejected','started','verified'],
                                        ['started','rejected','rejected'], ['started','transient','rejected']]):
                for i, event in enumerate(events):
                    row = dict(key=str(n)*24, kind='guide', at=self.at, event=event,
                               reason='write' if i == 2 else 'PRIVATE', url='PRIVATE')
                    stream.write(json.dumps(row)+'\n')
        report = self.snapshot()
        self.assertFalse(report['partial'])
        self.assertNotIn('PRIVATE', json.dumps(report))
        self.assertEqual(report['lastPublishedAt'], self.at)
        self.assertEqual(report['today']['news'], dict(found=3, skipped=1, held=1, errors=0, published=1))
        self.assertEqual(report['today']['guide'], dict(found=3, skipped=1, held=0, errors=1, published=1))
        self.assertEqual(report['today']['review']['published'], 0)
        self.assertEqual(report['week']['review']['published'], 1)
        self.assertEqual(sum(r['count'] for r in report['week']['reasons']), 4)

    def test_missing_and_untrusted_inputs(self):
        (self.news / 'budget.sqlite').unlink()
        (self.queue / 'data.json').symlink_to(self.inbox / 'inbox.json')
        self.log.write_bytes(b'{"unfinished":')
        report = self.snapshot()
        self.assertTrue(report['partial'])
        self.assertEqual(report['today']['astra']['tokens'], 120)
        self.assertFalse((self.news / 'budget.sqlite').exists())
        self.assertEqual(report['today']['news']['published'], 0)
        (self.root / 'vyx-news-luna').unlink()
        (self.root / 'vyx-news-luna').symlink_to(self.features)
        self.assertEqual(self.snapshot()['today']['astra']['tokens'], 120)

    def test_atomic_file_and_status(self):
        output = self.root / 'status.json'
        report = self.snapshot()
        publish(output, report)
        self.assertEqual(output.stat().st_mode & 0o777, 0o640)
        self.assertEqual(json.loads(output.read_text()), report)
        with patch('snapshot.os.replace', side_effect=OSError):
            with self.assertRaises(OSError):
                publish(output, {'partial':True})
        self.assertEqual(json.loads(output.read_text()), report)
        self.assertEqual(list(self.root.glob('.snapshot-*')), [])
        with patch('snapshot.subprocess.run') as cmd:
            for rc, expected in [(0,True), (3,False), (1,None)]:
                cmd.return_value.returncode = rc
                self.assertIs(n8n_active(), expected)


if __name__ == '__main__':
    unittest.main()
