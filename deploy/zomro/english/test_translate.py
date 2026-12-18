from pathlib import Path
import tempfile
import json
import sqlite3
import unittest

from translate import export, ingest, translate, verify


class Editions(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)
        self.db=sqlite3.connect(self.root/'content.sqlite')
        self.addCleanup(self.db.close)
        self.db.execute('CREATE TABLE records(id TEXT PRIMARY KEY,kind,version,status,published_at,data)')
        self.body="## Описание\n\n[Источник](https://example.org/a?b=1)\n![Фото](/editorial-media/1.png)\n[Купить](partner:service)\n[partner:service]\nСкорость 5,6%.\n" + chr(96)*3 + "js\nconst a = 'Тест';\n" + chr(96)*3
        self.original=dict(locale="ru",title="Тест",body=self.body,cover="/internal",email="PRIVATE",referralURL="PRIVATE",partners=["partner"])
        for rid,status,when,lang in [('live','published','2025','ru'),('draft','draft','2025','ru'),('retired','archived','2025','ru'),
                                    ('later','scheduled','2999','ru'),('futurelang','published','2025','de')]:
            self.db.execute("INSERT INTO records VALUES(?,'guide',1,?,?,?)",(rid,status,when,json.dumps({**self.original,'locale':lang})))
        self.db.commit()
        self.calls=0

    def model(self,payload,*_):
        self.calls+=1
        data=json.dumps(payload['lines'],ensure_ascii=False)
        self.assertNotIn('PRIVATE',data)
        self.assertNotIn('example.org',data)
        self.assertNotIn('partner:service',data)
        for word,new in [('Купить','Buy'),('Описание','Introduction'),('Источник','Source'),('Фото','Photo'),('Тест','Test'),('Скорость 5,6%','Speed 5.6%')]:
            data=data.replace(word,new)
        return json.loads(data)

    def pending(self):
        export(self.root)
        return json.loads((self.root/'english-input.json').read_text())

    def test_only_published_protected_data_cache_idempotence_and_new_version(self):
        jobs=self.pending()
        self.assertEqual(len(jobs),1)
        self.assertNotIn('PRIVATE',json.dumps(jobs))
        record=translate(jobs[0],self.root,None,self.model)
        self.assertIn('[Source](https://example.org/a?b=1)',record['fields']['body'])
        self.assertIn('![Photo](/editorial-media/1.png)',record['fields']['body'])
        self.assertIn("const a = 'Тест'",record['fields']['body'])
        self.assertEqual(translate(jobs[0],self.root,None,self.model),record)
        self.assertEqual(self.calls,1)
        ingest(self.root,[record])
        self.assertEqual(self.pending(),[])
        before=self.db.execute('SELECT * FROM record_english').fetchone()
        ingest(self.root,[record])
        self.assertEqual(before,self.db.execute('SELECT * FROM record_english').fetchone())
        self.db.execute("UPDATE records SET version=2 WHERE id='live'")
        self.db.commit()
        ingest(self.root,[record])
        self.assertEqual(self.pending()[0]['version'],2)
        self.assertEqual(self.db.execute("SELECT data FROM records WHERE id='live'").fetchone()[0],json.dumps(self.original))

    def test_do_not_import_after_archiving(self):
        record=translate(self.pending()[0],self.root,None,self.model)
        self.db.execute("UPDATE records SET status='archived' WHERE id='live'")
        self.db.commit()
        ingest(self.root,[record])
        self.assertEqual(self.db.execute("SELECT count(*) FROM record_english").fetchone()[0],0)

    def test_reject_unsafe_edits(self):
        for out in ['See Source](https://example.org)', '**[Source](https://example.org)**', '[Source](https://other.invalid)', '![Source](https://example.org)']:
            with self.assertRaises(ValueError):
                verify('[Источник](https://example.org)',out,'body')
        with self.assertRaises(ValueError):
            verify('Скорость 4,5%.','Speed 45%.','body')
        with self.assertRaises(ValueError):
            verify('Тест','Test на русском','title')
        with self.assertRaises(ValueError):
            verify('Сайт','Visit https://other.invalid','body')

    def test_retry_invalid_link_then_preserve_it(self):
        def initial(payload,*_):
            result=self.model(payload)
            if self.calls==1:
                result['body_2']='Source@@1@@'
            else:
                self.assertEqual(set(result),{'body_2'})
            return result
        data=translate(self.pending()[0],self.root,None,initial)
        self.assertEqual(self.calls,2)
        self.assertIn('[Source](https://example.org/a?b=1)',data['fields']['body'])
