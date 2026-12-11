# Удаление видео — план

Редакция1, implemented; пользовательская приёмка ожидается, 2026-12-11. Спека admin-delete-video.md; прямое
поручение пользователя разрешает реализацию и план без повторного апрува.

1. Backend-агент: dev/admin-plugin.mjs, scripts/portfolio-store.mjs,
   новый helper удаления при необходимости, meaningful tests fixture.
   DELETE /__admin/api/reels/:id, JSON {revision,confirm:true}; response State.
   Проверки origin/method/revision, prepared lock, filesystem boundaries,
   stage→JSON commit→cleanup с rollback; watcher не мешает транзакции.
2. UI-агент: main.tsx/admin.css; кнопка в карточке, явное подтверждение,
   DELETE и применение нового state через существующую синхронизацию.
   Не удалять при dirty/saving/merge/preparing; guard и понятная причина.
   Во время запроса UI блокирован, отмена не вызывает запрос.
3. Ведущий: review security/сохранности текущих данных, build/test пакетом,
   документы и локальный коммит. Не вызывать DELETE на реальной библиотеке.
   Проверить успешное удаление, отменуconfirm=false, stale revision, pathtraversal,
   sharedasset, activeprepare и rollback на fixture. Визуальная приёмка пользователем.


## Результат

UI и backend интегрированы. Build/TypeScript,51 Node-тест и diff-check прошли.
9 новых fixture-тестов проверяют success, confirm/origin/revision, удаление
всех AAC-версий, соседние файлы/справочники, traversal/symlinks/shared assets,
внешнюю CLI-блокировку, полный rollback JSON+медиа и ошибку финальной очистки.
API проверен middleware-пробником, браузер и реальные удаления не проверялись.
Стадия `.reels-delete-*` игнорируется Git: при редкой ошибке очистки сообщение
содержит путь к журналу/остаткам; ложного успеха нет. Source/metadata пользователя
не удалялись тестами. Следующий шаг — пользователь выбирает нужный ролик,
дожидается сохранения правок и подтверждает удаление. Пуша/деплоя нет.

## Визуальная корректировка · 11 декабря 2026

Прямое поручение: «кнопку удалить видео убери ... крестик в правом верхнем
углу карточки, когда на нее наводить». Убрать нижнюю кнопку/занимаемый отступ,
заменить абсолютным SVG-крестиком в углу. Desktop — hover/focus; touch без
hover — видимый небольшой крестик для доступности. Подтверждение и guards
не меняются. Агент main.tsx/admin.css, ведущий build/review/локальный коммит.
Без CUA/новых DOM-тестов, без изменений пользовательских JSON и файлов.

Корректировка выполнена: крестик34px поверх верхнего правого угла; desktop
hover/фокус самой кнопки, touch — видимый. Нижняя кнопка и отступ удалены.
Build/TypeScript и diff-check прошли, обработчик/confirmation/guards не менялись.
CUA не выполнялся. Следующий шаг — примерка пользователем.
