# Состояние проекта

Обновлено: 2026-11-17. Тип: observed для перечисленных команд и файлов.

- Каталог: `/Users/meat/dev/reels-portfolio`. Git инициализирован 2026-12-03, ветка `main`, `origin` — `lomeat/edit-portfolio`.
- Реализована лента: React/ReactDOM19.1.0, TypeScript5.8.3, Vite6.3.5, CSS, нативное видео.
- Зависимости подготовлены офлайн из уже установленной цепочки; версии и lock зафиксированы. Чистая установка — npm ci при доступном registry.
- Пять пользовательских оригиналов в public/videos/ сохранены. Веб-копии84.11МБ вместо403.63МБ находятся в public/videos/web/; реестр src/data/reels.ts. См. [медиа](video-delivery.md).
- Три стабильных DOM-плеера, кольцевая прокрутка, звук по нажатию, мобильная геометрия реализованы в src/features/feed/ReelsFeed.tsx и feed.css. Логика индексов — navigation.mjs.
- Спека2 утверждена; пользователь разрешил исполнение и отменил повторное согласование документов после «делай». Код выполнен, итоговая браузерная приёмка заблокирована.

## Команды из корня

| Команда | Результат в текущей сессии |
| --- | --- |
| npm run build | Успешная TypeScript-проверка и production build |
| npm test | Два meaningful Node-теста навигации пройдены; не браузерные |
| npm run prepare:videos | Пять outputs готовы; повторный запуск пропускает неизменные файлы |
| npm run dev | Vite запускается, но bind localhost отклонён окружением: listen EPERM |
| npm run preview -- --host 127.0.0.1 --port 4173 | Повторный запуск по просьбе пользователя: listen EPERM, сервер не поднят |
| npm ci | Для чистой установки при доступной сети; в текущей сессии registry не разрешается |

Production build копирует только подготовленные веб-видео, не оригиналы.
Приложение опубликовано на `https://lomeat-portfolio.vercel.app/`. В sandbox нельзя открыть HTTP-порт; браузерный
инструмент не разрешает file://. Обходы после отказа не использовались.
Подробнее: [проверка](verification-reels-feed-v1.md) и
[блокер окружения](experiments/2026-11-17-preview-environment.md).

Node.js v26.7.0, npm11.19.0, ffmpeg/ffprobe обнаружены в /opt/homebrew/bin.
Safari26.6 установлен, но runtime-проверка не проводилась. Chromium/iOS/
Android также не проверялись. Не считать сборку подтверждением loop,
autoplay, отсутствия визуального скачка или сетевой скорости.

## Публикация на Vercel

Проект `michael-filipenkos-projects/lomeat-portfolio`, GitHub `lomeat/edit-portfolio`, production `main`. 2026-12-03 первый Git-деплой и повтор в Preview остановились на клонировании. Тот же SHA-256 коммит `25f2a9b` клонируется по HTTPS без учётных данных. Ошибка Vercel зафиксирована до установки зависимостей. Совместимость с SHA-256 остаётся гипотезой, подробной причины в логе нет.

Деплой готовой сборки того же коммита через Vercel CLI 68.2.0 успешен. `npm run build` → скопировать `dist/` в `.vercel/output/static/`, записать `{"version":3}` в `.vercel/output/config.json` → `vercel deploy --prebuilt --prod --archive=tgz` из staging-каталога, привязанного к существующему проекту. Проверены публичный HTML и ответы `206` для видео и аудио. Привязка GitHub сохранена.
