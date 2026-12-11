# Локальная панель работ

11 декабря 2026; Node26.7.0, Vite6.3.5. Реализация dev-only, не облачная CMS.

- `/admin`: `dev/admin/*`, отдельный entry/CSS. API — `dev/admin-plugin.mjs`,
  Vite plugin `apply:serve`. В production entry импорта панели нет.
- GET/PUT `/__admin/api/state`: JSON metadata + media/job. PUT принимает
  revision/options/reels, serial queue и temp+rename защищают записи,
  устаревшая ревизия отклоняется409. Идентификаторы и src неизменяемы.
- POST `/__admin/api/upload?filename=...`: raw body, безопасное имя,
  временный файл и hardlink без перезаписи. Поддержаны MP4/MOV/M4V/WebM.
- POST `/__admin/api/prepare`: один Node child, журнал и состояние в памяти;
  закрытие dev-сервера завершает child. Скрипт дополнительно блокирует
  параллельную подготовку той же папки через PID lock в системной tmp.
- `src/data/portfolio.json`: revision, options authors/categories/tags,
  reels id/src/title/author/categories/tags/difficulty/descriptionMarkdown.
  Публичный адаптер вставляет author первым без дублей, отбирает manifest IDs.
- `scripts/discover-videos.mjs`: discovery прямых файлов public/videos,
  стабильные ID; переименование исходника сверяется с sourceSHA256 манифеста.
  Подсказки из имён и явных пометок не заменяют ручные метаданные.
- Подготовка сохраняет принятые entries манифеста и checkpoints после файлов.
  Ошибка одного файла не удаляет готовые, exit1 и журнал показывают ошибку.
  AAC копируется, другой звук перекодируется, отсутствующий звук заменяется
  тихой AAC-дорожкой для существующего Web Audio плеера.
- Кеш импортирует хеши из актуального JSON-манифеста, без перезапуска Vite.

Проверено: сборка, Node regression tests, HTTP чтение с реального dev-сервера,
изолированные API save/upload пробы и синтетическая FFmpeg-библиотека.
Production output проверен на отсутствие панели/API. Визуальная и мобильная
приёмка ожидается; полная библиотека пользователя не перекодировалась.
