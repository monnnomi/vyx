"""Read terminal autoposting evidence and publish only bounded, aggregate data."""
from collections import Counter
from contextlib import closing
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import re
import sqlite3
import stat
import subprocess
import tempfile
from zoneinfo import ZoneInfo


ROOT = Path('/var/lib')
OUTPUT = ROOT / 'vyx-analytics/status.json'
TZ = ZoneInfo('Asia/Yekaterinburg')
UTC = timezone.utc
SOURCES = ('news', 'guide', 'review')
MODELS = ('astra', 'sol')
BAD_INPUT = (OSError, sqlite3.Error, ValueError, TypeError, KeyError, OverflowError, RecursionError)
# No labels, URLs, slugs or arbitrary text from a model go to the dashboard.
REASONS = {
    'evidence': 'Мало подтверждений', 'method': 'Условия теста неясны',
    'relevance': 'Недостаточно пользы', 'minor': 'Незначительное изменение',
    'promotion': 'Реклама', 'rumor': 'Слухи', 'safety': 'Ограничения безопасности',
    'facts': 'Проверка фактов', 'visual': 'Визуальная проверка', 'art': 'Подготовка обложки',
    'fulltext': 'Полный текст недоступен', 'field': 'Поля материала',
    'label': 'Подписи обложки', 'significant': 'Не прошла оценку значимости',
    'rejected': 'Отказ при подготовке', 'hold': 'Проверка перед выпуском',
    'transient': 'Временная ошибка', 'failed': 'Техническая ошибка',
    'other': 'Другая причина',
}


def parse_date(value):
    if not isinstance(value, str) or len(value) > 40:
        raise ValueError('timestamp')
    at = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if at.tzinfo is None:
        raise ValueError('offset')
    return at.astimezone(UTC)


def stamp(at):
    return at.astimezone(UTC).isoformat(timespec='seconds').replace('+00:00', 'Z') if at else None


def directory(root, name):
    # DynamicUser directories may be symlinks to /var/lib/private/<unit>.
    real = (root / name).resolve(strict=True)
    if real not in (root / name, root / 'private' / name) or not real.is_dir():
        raise ValueError('directory')
    return real


def regular(path):
    info = path.lstat()
    if not stat.S_ISREG(info.st_mode):
        raise ValueError('not a file')
    return info


def read_object(path, limit=65536):
    if regular(path).st_size > limit:
        raise ValueError('too large')
    with open(path, 'rb', opener=lambda p, flags: os.open(p, flags | os.O_NOFOLLOW)) as stream:
        return obj(stream.read(limit + 1))


def obj(raw):
    row = json.loads(raw)
    if not isinstance(row, dict):
        raise ValueError('not an object')
    return row


def empty():
    return {
        **{kind: dict(found=0, skipped=0, published=0, held=0, errors=0) for kind in SOURCES},
        **{model: dict(tokens=0, requests=0, missing=0) for model in MODELS},
        'reasons': Counter(),
    }


class Report:
    def __init__(self, now):
        self.now = now
        self.usage_days = {key: set() for key in MODELS}
        self.today = now.astimezone(TZ).date()
        self.start = self.today - timedelta(days=6)
        self.data = dict(version=1, generatedAt=stamp(now), partial=False, today=empty(),
                         week=empty(), lastScanAt=None, inbox=None, lastPublishedAt=None)

    def periods(self, day):
        if self.start <= day <= self.today:
            yield self.data['week']
            if day == self.today:
                yield self.data['today']

    def event(self, when, kind, event, reason=None):
        if when > self.now:
            return
        if event == 'published':
            self.data['lastPublishedAt'] = max(self.data['lastPublishedAt'] or '', stamp(when))
        for period in self.periods(when.astimezone(TZ).date()):
            period[kind][event] += 1
            if reason:
                period['reasons'][REASONS.get(reason, REASONS['other'])] += 1

    def usage(self, folder):
        db = folder / 'budget.sqlite'
        regular(db)
        with closing(sqlite3.connect(db.as_uri() + '?mode=ro', uri=True, timeout=1)) as conn:
            conn.execute('PRAGMA query_only=ON')
            conn.execute('PRAGMA trusted_schema=OFF')
            for day, role, count, actual, missing in conn.execute("""
                SELECT day, role, COUNT(*), COALESCE(SUM(amount),0), COUNT(*)-COUNT(amount)
                FROM (SELECT day, role, CASE WHEN typeof(actual)='integer' AND actual>=0
                         THEN actual END AS amount FROM calls
                      WHERE day BETWEEN ? AND ? AND role IN ('astra','sol'))
                GROUP BY day, role
            """, (self.start.isoformat(), self.today.isoformat())):
                self.usage_days[role].add(day)
                for period in self.periods(datetime.strptime(day, '%Y-%m-%d').date()):
                    period[role]['requests'] += count
                    period[role]['tokens'] += actual
                    period[role]['missing'] += missing

    def inbox(self, folder):
        scan = read_object(folder / 'inbox.json', 8 * 1024 * 1024)
        if not isinstance(scan['review'], list):
            raise ValueError('feed')
        self.data['lastScanAt'] = stamp(parse_date(scan['generated']))
        self.data['inbox'] = len(scan['review'])

    def receipts(self, folder, features=False):
        for ticket in folder.iterdir():
            match = re.fullmatch(r'(guide|review)-[a-z0-9-]{1,100}\.json' if features
                                 else r'[a-z0-9-]{1,100}\.json', ticket.name)
            if not match:
                continue
            try:
                row = read_object(ticket)
                # 'released', 'scheduled' and 'checked' do not prove public availability.
                if row.get('status') == 'verified':
                    self.event(parse_date(row['publishedAt']), match[1] if features else 'news', 'published')
            except BAD_INPUT:
                self.data['partial'] = True

    def news(self, folder):
        # Use the final result per source. Replays, intermediate failures and
        # material that passed on retry must not inflate the rejection count.
        for item in folder.iterdir():
            if not re.fullmatch('[a-f0-9]{20}', item.name):
                continue
            try:
                if not stat.S_ISDIR(item.lstat().st_mode):
                    raise ValueError('source directory')
                files = {f.name: f for f in item.iterdir() if f.name in
                         ('source.json', 'result.json', 'missing-fulltext.json')}
                times = {name: datetime.fromtimestamp(regular(path).st_mtime, UTC)
                         for name, path in files.items()}
                if not times:
                    continue
                self.event(min(times.values()), 'news', 'found')
                if 'result.json' not in files:
                    if 'missing-fulltext.json' in times:
                        self.event(times['missing-fulltext.json'], 'news', 'held', 'fulltext')
                    continue
                result = read_object(files['result.json'])
                if result['status'] == 'checked':
                    continue
                when = parse_date(result['time']) if result.get('time') else times['result.json']
                if result['status'] == 'skip':
                    self.event(when, 'news', 'skipped', result.get('code') or 'other')
                elif result['status'] == 'hold':
                    review = result.get('review') or {}
                    reason = next((k for k in ('facts','visual','significant') if review.get(k) is False),
                                  result.get('field') or 'hold')
                    self.event(when, 'news', 'held', reason)
                    if reason == 'art' and result.get('attempt', 0) >= 3 and not review:
                        self.event(when, 'news', 'errors')
                else:
                    self.data['partial'] = True
            except BAD_INPUT:
                self.data['partial'] = True

    def features(self, folder):
        log = folder / 'decisions.jsonl'
        regular(log)
        started, last = {}, {}
        with open(log, 'rb', opener=lambda p, flags: os.open(p, flags | os.O_NOFOLLOW)) as stream:
            for raw in stream:
                try:
                    row = obj(raw)
                    kind, key = row['kind'], row['key']
                    if kind not in ('guide','review') or not re.fullmatch('[a-f0-9]{24}', key):
                        raise ValueError('job')
                    event, at = row['event'], parse_date(row['at'])
                    if at > self.now:
                        continue
                    topic = (kind, key)
                    if event == 'started':
                        started.setdefault(topic, at)
                    # cycle.sh may append a generic failed@stage after the worker's
                    # detailed rejection. Count this as one outcome.
                    if event == 'rejected' and row.get('reason') in ('plan','write','capture','stage','precheck'):
                        if last.get(topic, (None,))[0] in ('rejected','transient','failed'):
                            continue
                        event = 'failed'
                    last[topic] = event, at
                except BAD_INPUT:
                    self.data['partial'] = True
        for (kind, _), at in started.items():
            self.event(at, kind, 'found')
        for (kind, _), (event, at) in last.items():
            if event in ('hold','rejected','transient','failed'):
                field = {'hold':'held', 'rejected':'skipped'}.get(event, 'errors')
                self.event(at, kind, field, event)

    def snapshot(self, root, active):
        for name, process in (
            ('vyx-news-luna', self.usage),
            ('vyx-features', self.usage),
            ('vyx-english', self.usage),
            ('vyx-news-inbox', self.inbox),
            ('vyx-news-luna', self.news),
            ('vyx-features', self.features),
            ('vyx-editorial-queue', self.receipts),
            ('vyx-feature-publish', lambda folder: self.receipts(folder, True)),
        ):
            if name == 'vyx-english' and not (root / name).exists():
                continue
            try:
                process(directory(root, name))
            except BAD_INPUT:
                self.data['partial'] = True
        for key in ('today', 'week'):
            row = self.data[key]
            for role in MODELS:
                row[role]['days'] = (len(self.usage_days[role]) if key == 'week'
                                     else int(self.today.isoformat() in self.usage_days[role]))
            row['reasons'] = [dict(label=label, count=n) for label, n in row['reasons'].most_common()]
        self.data['n8nActive'] = active
        return self.data


def n8n_active():
    try:
        rc = subprocess.run(['/usr/bin/systemctl', 'is-active', '--quiet', 'vyx-n8n.service'],
                            timeout=4, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL).returncode
        return {0: True, 3: False}.get(rc)
    except (OSError, subprocess.TimeoutExpired):
        return None


def publish(path, report):
    payload = json.dumps(report, ensure_ascii=False, allow_nan=False, separators=(',', ':')).encode()
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix='.snapshot-')
    try:
        with os.fdopen(fd, 'wb') as stream:
            stream.write(payload)
            os.fchmod(fd, 0o640)
            stream.flush()
            os.fsync(fd)
        os.replace(tmp, path)
    finally:
        Path(tmp).unlink(missing_ok=True)


if __name__ == '__main__':
    publish(OUTPUT, Report(datetime.now(UTC)).snapshot(ROOT, n8n_active()))
