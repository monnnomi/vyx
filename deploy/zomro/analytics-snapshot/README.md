# Автопостинг в аналитике VYX

Служба раз в пять минут формирует закрытый файл `/var/lib/vyx-analytics/status.json` для редакции. Доступ на чтение есть у группы vyx. Служба использует только журналы обработки, квитанции выпуска и статус системной службы. Сайт не получает доступа к базам n8n и рабочих процессов. Скрипту не нужны сеть, ключи или авторизация в CMS. Публикация сводки атомарная.

## Что показывают числа

- `today` и `week` охватывают текущий день и семь календарных дней, включая текущий, по Екатеринбургу.
- `found` показывает число тем, взятых в обработку. Для новостей используется самая ранняя доступная отметка времени рабочего файла темы, для гайдов и обзоров — первый запуск по теме и жанру. Повторные попытки учитываются один раз.
- `published` учитывает только квитанции со статусом `verified` по времени публикации. Подтверждение может прийти позже. `lastPublishedAt` охватывает все сохранённые квитанции.
- `skipped`, `held` и `errors` отражают последние известные решения по темам и их даты. Исправленная ошибка исчезает из среза. Ошибки включают только зарегистрированные сбои обработки и исчерпанные попытки генерации обложки. Причины группируются по фиксированному словарю. Суммы по стадиям могут различаться, например, если тему взяли вчера и выпустили сегодня.
- `requests` показывает число обращений к модели в рабочих журналах новостей и длинных материалов. `tokens` — сумма полученных от API значений usage.total_tokens. У `missing` запросов это значение пока отсутствует. Баланс пакета и тарификация провайдера здесь не рассчитываются.
- `n8nActive` отражает состояние службы n8n. `null` означает, что оно неизвестно. `lastScanAt` и `inbox` показывают время последнего отбора и число кандидатов в последнем списке проверки. При `partial=true` часть источников недоступна, числа неполные.

## Проверка и установка

Локальные тесты используют временный каталог.

```sh
python3 -B -m unittest -v test_snapshot.py
```

Устанавливать из проверенного каталога на сервере отдельно от выпуска сайта, от имени администратора.

```sh
install -d -o root -g root -m 0755 /opt/vyx-analytics-snapshot
install -o root -g root -m 0644 snapshot.py /opt/vyx-analytics-snapshot/
install -o root -g root -m 0644 vyx-analytics-snapshot.service vyx-analytics-snapshot.timer /etc/systemd/system/
systemd-analyze verify /etc/systemd/system/vyx-analytics-snapshot.service /etc/systemd/system/vyx-analytics-snapshot.timer
systemctl daemon-reload
systemctl start vyx-analytics-snapshot.service
runuser -u vyx -- cat /var/lib/vyx-analytics/status.json
systemctl enable --now vyx-analytics-snapshot.timer
systemctl is-active vyx-analytics-snapshot.timer
```

Проверить дату `generatedAt`, признаки `partial`, `n8nActive` и факт обновления после следующего цикла. Для приостановки сбора достаточно `systemctl disable --now vyx-analytics-snapshot.timer`. На публикации это не влияет.
