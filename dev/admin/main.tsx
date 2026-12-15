import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { ChangeEvent } from 'react';
import './admin.css';
import { removeAuthor, removeVocabulary, renameVocabulary } from './metadata-editing.mjs';
import { mergeSavedPortfolio, mergeThreeWay, reconcileCatalog } from './autosave-state.mjs';
import type { MergeConflict } from './autosave-state.mjs';

type Difficulty = 'сложный' | 'средний' | 'простой';
type Options = { authors: string[]; categories: string[]; tags: string[] };
type Reel = {
  id: string;
  src: string;
  title: string;
  addedAt?: string;
  pinned?: boolean;
  author: string;
  categories: string[];
  tags: string[];
  difficulty?: Difficulty;
  descriptionMarkdown: string;
};
type Portfolio = { revision: number; options: Options; reels: Reel[] };
type State = Portfolio & {
  media: { id: string; src: string; source: string; originalExists: boolean; prepared: boolean }[];
  job: { running: boolean; logs: string[]; error: string | null };
};
type UploadResult = { name: string; error?: string };
const DRAFT_KEY = 'lomeat-admin-draft-v1';

function portfolioSignature(value: Pick<Portfolio, 'options' | 'reels'>) {
  return JSON.stringify({ options: value.options, reels: value.reels }, (_, item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]));
  });
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/__admin/api/${path}`, init);
  const value = await response.json();
  if (!response.ok) {
    throw Object.assign(new Error(value.error || (response.status === 409
      ? 'Данные изменились в другой вкладке. Ваши правки сохранены в этой форме. Обновите список с диска перед повторным редактированием.'
      : 'Не удалось выполнить запрос.')), { status: response.status });
  }
  return value;
}

function sameLabel(a: string, b: string) {
  return a.toLocaleLowerCase('ru') === b.toLocaleLowerCase('ru');
}

function PillIcon({ kind }: { kind: 'plus' | 'close' | 'chevron' }) {
  const path = kind === 'plus' ? 'M12 5v14M5 12h14' : kind === 'close' ? 'M6 6l12 12M18 6L6 18' : 'm6 9 6 6 6-6';
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={path} /></svg>;
}

function AddChoice({ label, options, selected, onToggle, onCreate, disabled, trigger = '+', triggerClass = 'pill-add' }: {
  label: string; options: string[]; selected: string[]; onToggle: (value: string) => void;
  onCreate: (value: string) => void; disabled: boolean; trigger?: string; triggerClass?: string;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const container = useRef<HTMLDivElement>(null);
  const triggerButton = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const choiceList = useRef<HTMLDivElement>(null);
  const [popupLayout, setPopupLayout] = useState({ top: 0, maxHeight: 0, ready: false });
  const dropdownId = useId();
  const choices = [...options, ...selected].filter((option, index, values) => values.findIndex(value => sameLabel(value, option)) === index);
  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, [open]);
  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
  const choicesKey = choices.join('\0');
  const selectionKey = selected.join('\0');
  useLayoutEffect(() => {
    if (!open || !popup.current || !choiceList.current) return;
    const menu = popup.current;
    const list = choiceList.current;
    const anchor = container.current?.closest<HTMLElement>('.pills');
    if (!anchor) return;
    const viewport = window.visualViewport;
    const header = document.querySelector<HTMLElement>('.admin-header');
    let frame = 0;
    const measure = () => {
      const rect = anchor.getBoundingClientRect();
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
      const topLimit = Math.max(viewportTop, header?.getBoundingClientRect().bottom ?? viewportTop) + 8;
      const bottomLimit = viewportBottom - 8;
      const belowStart = Math.max(rect.bottom + 8, topLimit);
      const aboveEnd = Math.min(rect.top - 8, bottomLimit);
      const below = Math.max(0, bottomLimit - belowStart);
      const above = Math.max(0, aboveEnd - topLimit);
      const style = getComputedStyle(menu);
      const borders = parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
      // A constrained list retains its full scrollHeight, so its natural size
      // can be measured without removing the current viewport constraint.
      const naturalHeight = menu.scrollHeight + list.scrollHeight - list.clientHeight + borders;
      const useBelow = naturalHeight <= below || (naturalHeight > above && below >= above);
      const available = Math.floor(useBelow ? below : above);
      const top = Math.round(useBelow ? belowStart - rect.top : aboveEnd - rect.top - Math.min(naturalHeight, available));
      setPopupLayout(previous => previous.ready && previous.top === top && previous.maxHeight === available
        ? previous : { top, maxHeight: available, ready: true });
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);
    observer?.observe(anchor);
    observer?.observe(menu);
    observer?.observe(list);
    if (header) observer?.observe(header);
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    viewport?.addEventListener('resize', schedule);
    viewport?.addEventListener('scroll', schedule);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      viewport?.removeEventListener('resize', schedule);
      viewport?.removeEventListener('scroll', schedule);
    };
  }, [open, choicesKey, selectionKey]);
  const create = () => {
    if (disabled || !value.trim()) return;
    onCreate(value.trim());
    setValue('');
  };
  return <div ref={container} className={open ? 'add-choice add-choice--open' : 'add-choice'} onKeyDown={event => {
    if (event.key === 'Escape' && open) {
      event.preventDefault(); event.stopPropagation(); setOpen(false); triggerButton.current?.focus();
    }
  }}>
    <button ref={triggerButton} className={triggerClass} type="button" disabled={disabled} aria-label={label} aria-expanded={open} aria-controls={open ? dropdownId : undefined} onClick={() => setOpen(previous => !previous)}>{trigger === '+' ? <PillIcon kind="plus" /> : trigger}</button>
    {open && <div ref={popup} id={dropdownId} className="choice-popover" role="group" aria-label={label} style={{ top: popupLayout.top, maxHeight: popupLayout.maxHeight, visibility: popupLayout.ready ? undefined : 'hidden' }}>
      <p className="choice-title">{label}</p>
      <div className="choice-create">
        <input aria-label={`Новый пункт: ${label}`} value={value} disabled={disabled} placeholder="Новый пункт" onChange={event => setValue(event.target.value)} onKeyDown={event => {
          if (event.key === 'Enter') { event.preventDefault(); create(); }
        }} />
        <button type="button" disabled={disabled || !value.trim()} onClick={create}>Добавить</button>
      </div>
      <div ref={choiceList} className="choice-options">
        {choices.map(option => <label className="choice-option" key={option}>
          <input type="checkbox" checked={selected.some(value => sameLabel(value, option))} disabled={disabled} onChange={() => onToggle(option)} />
          <span>{option}</span>
        </label>)}
        {!choices.length && <p className="choice-empty">Пока нет вариантов — добавьте первый.</p>}
      </div>
    </div>}
  </div>;
}


function VocabularyPanel({ kind, values, disabled, onCreate, onRename, onRemove }: {
  kind: 'categories' | 'tags'; values: string[]; disabled: boolean;
  onCreate: (value: string) => void; onRename: (from: string, to: string) => void;
  onRemove: (value: string) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [edited, setEdited] = useState('');
  const [newValue, setNewValue] = useState('');
  const title = kind === 'categories' ? 'Типы' : 'Теги';
  const singular = kind === 'categories' ? 'тип' : 'тег';
  const apply = () => {
    if (disabled || editing === null || !edited.trim()) return;
    onRename(editing, edited.trim()); setEditing(null);
  };
  const create = () => {
    if (disabled || !newValue.trim()) return;
    onCreate(newValue.trim()); setNewValue('');
  };
  return <details className={`authors-panel vocabulary-panel vocabulary-panel--${kind}`}>
    <summary>{title} · {values.length}</summary>
    <p className="muted">Изменения действуют на все работы. Нажмите на название, чтобы переименовать; крестик удаляет пункт у всех роликов.</p>
    <div className="pills author-library">{values.map(value => editing === value
      ? <span className="vocabulary-edit" key={value}>
        <input autoFocus aria-label={`Новое название: ${value}`} value={edited} disabled={disabled} onChange={event => setEdited(event.target.value)} onKeyDown={event => {
          if (event.key === 'Enter') { event.preventDefault(); apply(); }
          if (event.key === 'Escape') { event.preventDefault(); setEditing(null); }
        }} />
        <button type="button" disabled={disabled || !edited.trim()} aria-label={`Применить название ${singular}а`} onClick={apply}>✓</button>
        <button type="button" className="quiet" disabled={disabled} aria-label="Отменить переименование" onClick={() => setEditing(null)}>×</button>
      </span>
      : <span className="pill" key={value}>
        <button type="button" className="pill-value" disabled={disabled} aria-label={`Переименовать ${singular} «${value}»`} title="Переименовать" onClick={() => { setEditing(value); setEdited(value); }}>{value}<span className="vocabulary-edit-icon" aria-hidden="true">✎</span></button>
        <button type="button" className="pill-remove" disabled={disabled} aria-label={`Удалить ${singular} «${value}» из всех работ`} onClick={() => onRemove(value)}><PillIcon kind="close" /></button>
      </span>)}</div>
    <div className="new-option"><input aria-label={`Новый ${singular} в общем списке`} value={newValue} disabled={disabled} placeholder={`Добавить ${singular}`} onChange={event => setNewValue(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); create(); } }} /><button type="button" disabled={disabled || !newValue.trim()} onClick={create}>Добавить</button></div>
  </details>;
}

function Preview({ src, title }: { src: string; title: string }) {
  const container = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [near, setNear] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!container.current || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(entries => setNear(entries[0].isIntersecting), { rootMargin: '300px' });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => { setFailed(false); }, [src]);
  useEffect(() => { if (!near) video.current?.pause(); }, [near]);
  return <div ref={container} className="card-preview">
    {src && near ? <video ref={video} controls playsInline preload="metadata" src={src} aria-label={`Предпросмотр «${title}»`} onError={() => setFailed(true)} onPlay={event => {
      document.querySelectorAll<HTMLVideoElement>('.catalog video').forEach(element => { if (element !== event.currentTarget) element.pause(); });
    }} /> : <button type="button" className="preview-placeholder" onClick={() => setNear(true)} disabled={!src}>{src ? 'Загрузить предпросмотр' : 'Видео недоступно'}</button>}
    {failed && <p className="preview-error">Браузер не открыл этот исходник. Подготовьте веб-копию.</p>}
  </div>;
}

function ReelCard({ reel, media, options, disabled, update, addOption, deleteDisabledReason, deleting, onDelete }: {
  reel: Reel; media?: State['media'][number]; options: Options; disabled: boolean;
  update: (patch: Partial<Reel>) => void;
  addOption: (kind: keyof Options, value: string) => void;
  deleteDisabledReason: string; deleting: boolean; onDelete: () => void;
}) {
  const previewSrc = media?.prepared ? media.src : media?.originalExists ? '/videos/' + encodeURIComponent(media.source) : '';
  const filename = media?.source || reel.src;
  const pinAction = reel.pinned ? 'Открепить' : 'Закрепить';
  const missingFields = [
    !reel.author.trim() && 'автор',
    !reel.categories.some(value => value.trim()) && 'типы',
    !reel.tags.some(tag => tag.trim()) && 'теги',
    !['простой', 'средний', 'сложный'].includes(reel.difficulty || '') && 'сложность',
  ].filter(Boolean);
  const complete = missingFields.length === 0;
  const categoryOptions = options.categories.filter(option => !sameLabel(option, reel.author));
  return <article className={`reel-card ${complete ? 'reel-card--complete' : 'reel-card--error'}`} aria-label={filename}>
    <button type="button" className="pin-video" disabled={disabled} title={pinAction}
      aria-label={`${pinAction} «${filename}»`} aria-pressed={Boolean(reel.pinned)}
      onClick={() => update({ pinned: !reel.pinned })}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path transform="rotate(40 12 12)" d="M7 3h10v2l-1.5 1v5l3 2v2h-13v-2l3-2V6L7 5ZM12 15v7" />
      </svg>
    </button>
    <button type="button" className="delete-video" disabled={Boolean(deleteDisabledReason)} aria-label={`Удалить видео «${filename}»`} aria-busy={deleting} data-deleting={deleting} title={deleteDisabledReason || `Удалить «${filename}» и его файлы`} onClick={onDelete}><PillIcon kind="close" /></button>
    <Preview src={previewSrc} title={filename} />
    <div className="card-body">
      <div className="card-status"><span>{media?.prepared ? 'Готов к показу' : 'Нужна подготовка'}</span><strong className={complete ? 'card-status--complete' : 'card-status--incomplete'}>{complete ? 'Всё заполнено' : `Заполните: ${missingFields.join(', ')}`}</strong></div>
      <h3 className="card-title">{filename}</h3>
      <fieldset disabled={disabled}>
        <div className="card-field-label">Типы · автор первым</div>
        <div className="pills pills--categories">
          <AddChoice label="Выбрать автора" options={options.authors} selected={reel.author ? [reel.author] : []} onToggle={value => update({ author: sameLabel(value, reel.author) ? '' : value })} onCreate={value => addOption('authors', value)} disabled={disabled} trigger={reel.author || '+ Автор'} triggerClass={reel.author ? 'pill author-trigger' : 'pill author-trigger missing-author'} />
          {reel.categories.map(value => <span className="pill" key={value}><span>{value}</span><button type="button" className="pill-remove" aria-label={`Убрать тип ${value}`} onClick={() => update({ categories: reel.categories.filter(item => item !== value) })}><PillIcon kind="close" /></button></span>)}
          <AddChoice label="Типы ролика" options={categoryOptions} selected={reel.categories} onToggle={value => update({ categories: reel.categories.some(item => sameLabel(item, value)) ? reel.categories.filter(item => !sameLabel(item, value)) : [...reel.categories, value] })} onCreate={value => addOption('categories', value)} disabled={disabled} />
        </div>
        <div className="card-field-label">Выполненные работы</div>
        <div className="pills pills--tags">
          <span className="difficulty-control" data-difficulty={reel.difficulty || ''}>
            <span className="difficulty-size" aria-hidden="true">{reel.difficulty || '+ сложность'}</span>
            <select className="difficulty-pill" aria-label={`Сложность ролика «${filename}»`} value={reel.difficulty || ''} onChange={event => update({ difficulty: (event.target.value || undefined) as Difficulty | undefined })}><option value="">+ сложность</option><option value="простой">простой</option><option value="средний">средний</option><option value="сложный">сложный</option></select>
            <span className="difficulty-arrow" aria-hidden="true"><PillIcon kind="chevron" /></span>
          </span>
          {reel.tags.map(value => <span className="pill" key={value}><span>{value}</span><button type="button" className="pill-remove" aria-label={`Убрать тег ${value}`} onClick={() => update({ tags: reel.tags.filter(item => item !== value) })}><PillIcon kind="close" /></button></span>)}
          <AddChoice label="Теги выполненных работ" options={options.tags} selected={reel.tags} onToggle={value => update({ tags: reel.tags.some(item => sameLabel(item, value)) ? reel.tags.filter(item => !sameLabel(item, value)) : [...reel.tags, value] })} onCreate={value => addOption('tags', value)} disabled={disabled} />
        </div>
      </fieldset>
      <p className="source-status">{media?.originalExists ? 'Исходник есть' : 'Только веб-копия'}</p>
    </div>
  </article>;
}

function Admin() {
  const [data, setData] = useState<State | null>(null);
  const [draft, setDraft] = useState<Portfolio | null>(null);
  const [search, setSearch] = useState('');
  const [onlyMissingAuthors, setOnlyMissingAuthors] = useState(false);
  const [busy, setBusy] = useState<'loading' | 'uploading' | 'deleting' | ''>('loading');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState('');
  const [saveError, setSaveError] = useState('');
  const [mergeConflicts, setMergeConflicts] = useState<MergeConflict[]>([]);
  const conflictsRef = useRef<MergeConflict[]>([]);
  const [merging, setMerging] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [uploads, setUploads] = useState<UploadResult[]>([]);
  const [uploadName, setUploadName] = useState('');
  const [newAuthor, setNewAuthor] = useState('');
  const baseRef = useRef<Portfolio | null>(null);
  const draftRef = useRef<Portfolio | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef(false);
  const synchronizing = useRef(false);
  const catalogPending = useRef(false);
  const blocked = useRef(false);
  const busyRef = useRef(busy);
  const fileInput = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const dirty = Boolean(draft && data && portfolioSignature(draft) !== portfolioSignature(data));
  const running = Boolean(data?.job.running);
  const locked = Boolean(busy || running);
  busyRef.current = busy;

  function isDirty() {
    return Boolean(baseRef.current && draftRef.current && portfolioSignature(baseRef.current) !== portfolioSignature(draftRef.current));
  }
  function operation(next: typeof busy) { busyRef.current = next; setBusy(next); }
  function publishDraft(next: Portfolio) { draftRef.current = next; setDraft(next); }
  function publishConflicts(next: MergeConflict[]) { conflictsRef.current = next; setMergeConflicts(next); }
  function adopt(state: State) {
    baseRef.current = state;
    draftRef.current = { revision: state.revision, options: state.options, reels: state.reels };
    setData(state); setDraft(draftRef.current);
  }
  function scheduleSave(delay = 0) {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => { saveTimer.current = null; void saveCurrent(); }, delay);
  }
  function applyServer(state: State) {
    const base = baseRef.current;
    const current = draftRef.current;
    if (base && current && conflictsRef.current.length) {
      // Keep choices pending even when polling observes a newer saved version.
      // Remove missing catalogue rows and adopt managed paths without touching choices.
      const currentRows = new Map(current.reels.map(reel => [reel.id, reel]));
      const activeIds = new Set(state.reels.map(reel => reel.id));
      const pending = conflictsRef.current.filter(conflict => conflict.reelId === null || activeIds.has(conflict.reelId));
      publishConflicts(pending);
      setData({ ...state, revision: base.revision, options: base.options, reels: base.reels });
      publishDraft({ ...current, reels: state.reels.map(reel => ({ ...(currentRows.get(reel.id) ?? reel), id: reel.id, src: reel.src })) });
      blocked.current = true;
      if (!pending.length) setSaveError('Работы с конфликтами удалены из папки. Нажмите «Объединить изменения», чтобы сверить оставшийся черновик.');
      return false;
    }
    if (!base || !current || !isDirty() || portfolioSignature(current) === portfolioSignature(state)) {
      adopt(state); return true;
    }
    const result = reconcileCatalog<Portfolio>(base, current, state);
    baseRef.current = result.base;
    setData({ ...state, revision: result.base.revision, options: result.base.options, reels: result.base.reels });
    publishDraft(result.draft);
    if (!result.canRebase) {
      blocked.current = true;
      setSaveError('Данные изменились в другой вкладке. Ваш черновик сохранён; автосохранение остановлено, чтобы не затереть чужие правки.');
    }
    return result.canRebase;
  }
  async function syncCatalog() {
    if (inFlight.current || synchronizing.current) { catalogPending.current = true; return false; }
    synchronizing.current = true; setSyncing(true);
    try {
      const state = await request<State>('state');
      if (!mounted.current) return false;
      const safe = applyServer(state);
      if (state.job.error) setError(state.job.error);
      if (safe && !blocked.current && isDirty()) scheduleSave();
      return safe;
    } catch (caught) {
      if (mounted.current) setError(caught instanceof Error ? caught.message : 'Не удалось обновить каталог.');
      return false;
    } finally {
      synchronizing.current = false; setSyncing(false);
      if (catalogPending.current && mounted.current) { catalogPending.current = false; void syncCatalog(); }
    }
  }
  async function saveCurrent() {
    if (!mounted.current || blocked.current || !isDirty() || !baseRef.current || !draftRef.current) return;
    if (inFlight.current) return; // Its completion will drain newer edits.
    if (synchronizing.current || busyRef.current) { scheduleSave(100); return; }
    const sent: Portfolio = { ...draftRef.current, revision: baseRef.current.revision };
    inFlight.current = true;
    setSaving(true);
    try {
      const state = await request<State>('state', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sent) });
      if (!mounted.current) return;
      const current = draftRef.current ?? sent;
      baseRef.current = state;
      setData(state);
      publishDraft(mergeSavedPortfolio<Portfolio>(sent, current, state));
      setSaveError('');
    } catch (caught) {
      if (!mounted.current) return;
      blocked.current = true;
      if (caught instanceof Error && 'status' in caught && caught.status === 409) {
        try {
          const state = await request<State>('state');
          if (mounted.current && applyServer(state)) { blocked.current = false; setSaveError(''); }
        } catch { setSaveError('Не удалось сверить изменения каталога. Черновик сохранён. Повторите попытку.'); }
      } else setSaveError(caught instanceof Error ? caught.message : 'Не удалось сохранить изменения. Черновик сохранён.');
    } finally {
      inFlight.current = false;
      if (mounted.current) {
        setSaving(false);
        if (catalogPending.current) { catalogPending.current = false; await syncCatalog(); }
        if (!blocked.current && isDirty()) scheduleSave();
      }
    }
  }
  async function retrySave() {
    if (inFlight.current || synchronizing.current || conflictsRef.current.length) return;
    blocked.current = false;
    setSaveError(''); setError('');
    if (await syncCatalog()) { if (!blocked.current) scheduleSave(); }
    else { blocked.current = true; setSaveError(previous => previous || 'Не удалось проверить сохранённые данные. Черновик остаётся в этой вкладке.'); }
  }
  async function discardDraft() {
    if (inFlight.current || synchronizing.current || !window.confirm('Загрузить сохранённую версию и сбросить локальный черновик?')) return;
    try { const state = await request<State>('state'); publishConflicts([]); adopt(state); blocked.current = false; setSaveError(''); setError(''); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось загрузить данные.'); }
  }
  function exportDraft() {
    if (!draftRef.current || !baseRef.current) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify({
      draft: draftRef.current, base: baseRef.current, conflicts: conflictsRef.current,
    }, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url; link.download = `portfolio-draft-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.append(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function mergeChanges() {
    if (inFlight.current || synchronizing.current || busyRef.current || conflictsRef.current.length) return;
    blocked.current = true;
    synchronizing.current = true; setSyncing(true); setMerging(true);
    try {
      const state = await request<State>('state');
      if (!mounted.current || !baseRef.current || !draftRef.current) return;
      // Read the current buffer after the request so typing during the request survives.
      const result = mergeThreeWay<Portfolio>(baseRef.current, draftRef.current, state);
      baseRef.current = state; setData(state); publishDraft(result.draft); publishConflicts(result.conflicts);
      blocked.current = result.conflicts.length > 0;
      setSaveError(result.conflicts.length ? 'Выберите версию каждого спорного поля. Остальные изменения уже объединены; до вашего выбора запись остановлена.' : '');
      setNotice(result.conflicts.length ? '' : 'Изменения объединены. Автосохранение продолжено.');
      if (!result.conflicts.length && isDirty()) scheduleSave();
    } catch (caught) {
      setSaveError(caught instanceof Error ? caught.message : 'Не удалось объединить изменения. Черновик сохранён.');
    } finally {
      synchronizing.current = false; setSyncing(false); setMerging(false);
      if (catalogPending.current && mounted.current) { catalogPending.current = false; void syncCatalog(); }
    }
  }
  function resolveConflict(conflict: MergeConflict, side: 'local' | 'server') {
    const current = draftRef.current;
    if (!current || inFlight.current || synchronizing.current || busyRef.current) return;
    // The local button accepts what is in the editor now, including later typing.
    if (side === 'server') {
      if (conflict.reelId === null) publishDraft({ ...current, options: { ...current.options, [conflict.field]: conflict.server } } as Portfolio);
      else publishDraft({ ...current, reels: current.reels.map(reel => reel.id === conflict.reelId ? { ...reel, [conflict.field]: conflict.server } : reel) } as Portfolio);
    }
    const remaining = conflictsRef.current.filter(item => item.reelId !== conflict.reelId || item.field !== conflict.field);
    publishConflicts(remaining);
    if (!remaining.length) {
      blocked.current = false; setSaveError(''); setNotice('Спорные поля выбраны. Автосохранение продолжено.');
      if (isDirty()) scheduleSave();
    }
  }
  async function initialLoad() {
    operation('loading'); setError('');
    try {
      const state = await request<State>('state');
      if (!mounted.current) return;
      let recovered: { draft: Portfolio; base: Portfolio; conflicts?: MergeConflict[] } | null = null;
      try { recovered = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null'); } catch { /* Storage is optional. */ }
      if (recovered?.draft?.reels && recovered.base?.reels && (recovered.conflicts?.length || portfolioSignature(recovered.draft) !== portfolioSignature(state))) {
        baseRef.current = recovered.base; draftRef.current = recovered.draft;
        if (recovered.conflicts?.length) {
          publishConflicts(recovered.conflicts);
          blocked.current = true;
          setSaveError('Восстановлены нерешённые конфликты. Выберите версии спорных полей ниже.');
        }
        applyServer(state);
        setNotice('Восстановлены изменения этой вкладки.');
      } else adopt(state);
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось загрузить список.'); }
    finally { if (mounted.current) { operation(''); if (!blocked.current && isDirty()) scheduleSave(); } }
  }
  useEffect(() => {
    mounted.current = true;
    void initialLoad();
    const changed = () => { void syncCatalog(); };
    import.meta.hot?.on('admin:catalog-changed', changed);
    return () => {
      mounted.current = false;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      import.meta.hot?.off('admin:catalog-changed', changed);
    };
  }, []);
  useEffect(() => {
    const timer = window.setInterval(() => { if (!busyRef.current) void syncCatalog(); }, running ? 2000 : 5000);
    return () => window.clearInterval(timer);
  }, [running]);
  useEffect(() => {
    if (!data || !draft) return;
    try {
      if (dirty || mergeConflicts.length) sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ draft, base: baseRef.current, conflicts: mergeConflicts }));
      else sessionStorage.removeItem(DRAFT_KEY);
    } catch { /* The in-memory draft still works when storage is unavailable. */ }
  }, [data, draft, dirty, mergeConflicts]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!isDirty() && !conflictsRef.current.length) return;
      event.preventDefault(); event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  function updateReel(reelId: string, patch: Partial<Reel>) {
    const current = draftRef.current;
    if (!current || locked) return;
    publishDraft({ ...current, reels: current.reels.map(reel => reel.id === reelId ? { ...reel, ...patch } : reel) });
    setNotice('');
    scheduleSave();
  }
  function addOption(kind: keyof Options, value: string, reelId?: string) {
    const current = draftRef.current;
    if (!current || locked || !value.trim()) return;
    const normalized = kind === 'authors' ? value.trim() : value.trim().toLocaleLowerCase('ru');
    const existing = current.options[kind].find(option => sameLabel(option, normalized));
    const chosen = existing || normalized;
    publishDraft({
      ...current,
      options: existing ? current.options : { ...current.options, [kind]: [...current.options[kind], chosen] },
      reels: current.reels.map(reel => {
        if (reel.id !== reelId) return reel;
        if (kind === 'authors') return { ...reel, author: chosen };
        return reel[kind].some(option => sameLabel(option, chosen)) ? reel : { ...reel, [kind]: [...reel[kind], chosen] };
      }),
    });
    setNotice(''); scheduleSave();
  }
  function deleteAuthor(author: string) {
    const current = draftRef.current;
    if (!current || locked) return;
    const result = removeAuthor(current, author);
    publishDraft(result.portfolio);
    setNotice(result.replacement
      ? `Автор «${author}» удалён. В ${result.affected} работах заменён на «${result.replacement}».`
      : `Автор «${author}» удалён. В ${result.affected} работах автор снят — карточки выделены для настройки.`);
    scheduleSave();
  }
  function editSharedVocabulary(kind: 'categories' | 'tags', from: string, to?: string) {
    const current = draftRef.current;
    if (!current || locked) return;
    publishDraft(to === undefined ? removeVocabulary(current, kind, from) : renameVocabulary(current, kind, from, to));
    setNotice(''); scheduleSave();
  }
  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length || locked || isDirty() || inFlight.current) return;
    operation('uploading'); setError(''); setNotice(''); setUploads([]);
    const results: UploadResult[] = [];
    for (const file of files) {
      setUploadName(file.name);
      try {
        await request('upload?filename=' + encodeURIComponent(file.name), {
          method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file,
        });
        results.push({ name: file.name });
      } catch (caught) { results.push({ name: file.name, error: caught instanceof Error ? caught.message : 'Ошибка загрузки' }); }
      setUploads([...results]);
    }
    await syncCatalog();
    setUploadName(''); operation('');
    const accepted = results.filter(result => !result.error).length;
    setNotice(accepted ? `Загружено файлов: ${accepted}. Запустите подготовку, чтобы добавить их в ленту.` : 'Новые файлы не добавлены. Посмотрите результат загрузки.');
  }
  function deletionBlockReason() {
    if (conflictsRef.current.length || blocked.current) return 'Сначала разрешите конфликт или ошибку сохранения.';
    if (isDirty() || inFlight.current || saving) return 'Дождитесь автосохранения изменений.';
    if (data?.job.running) return 'Дождитесь завершения подготовки видео.';
    if (busyRef.current || synchronizing.current || merging || syncing) return 'Дождитесь завершения текущей операции.';
    return '';
  }
  async function deleteVideo(id: string) {
    const reason = deletionBlockReason();
    if (reason) { setError(reason); return; }
    const reel = draftRef.current?.reels.find(item => item.id === id);
    const media = data?.media.find(item => item.id === id);
    if (!reel || !media || !baseRef.current) { setError('Обновите каталог: данные этого видео уже изменились.'); return; }
    const confirmation = `Удалить видео «${media.source}»?\n\nБудут удалены:${media.originalExists ? `\n• исходник public/videos/${media.source}` : ''}\n• веб-копия ${reel.src} (если есть)\n• отдельные аудиодорожки этого ролика из public/videos/web\n\nРолик исчезнет из каталога и основной ленты. Это действие нельзя отменить.`;
    if (!window.confirm(confirmation)) return;
    const changedReason = deletionBlockReason();
    if (changedReason) { setError(changedReason); return; }
    const revision = baseRef.current.revision;
    operation('deleting'); setDeletingId(id); setError(''); setNotice('');
    synchronizing.current = true; setSyncing(true);
    let needsRefresh = false;
    try {
      const state = await request<State>(`reels/${encodeURIComponent(id)}`, {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision, confirm: true }),
      });
      if (!mounted.current) return;
      // A newer local buffer, if one appeared, still goes through the safe merge.
      applyServer(state);
      setNotice(`Видео «${media.source}» и его файлы удалены.`);
    } catch (caught) {
      needsRefresh = true;
      if (mounted.current) setError(caught instanceof Error ? caught.message : 'Не удалось удалить видео.');
    } finally {
      synchronizing.current = false;
      if (mounted.current) {
        operation(''); setSyncing(false); setDeletingId('');
        if (needsRefresh || catalogPending.current) {
          catalogPending.current = false;
          await syncCatalog();
        }
        if (!blocked.current && isDirty()) scheduleSave();
      }
    }
  }
  async function prepare() {
    if (locked || isDirty() || inFlight.current) return;
    setError(''); setNotice(''); operation('loading');
    try { applyServer(await request<State>('prepare', { method: 'POST' })); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось начать подготовку.'); }
    finally { operation(''); }
  }

  if (!data || !draft) return <main className="startup">
    <h1>Работы портфолио</h1>
    {error ? <><p role="alert">{error}</p><button onClick={() => void initialLoad()}>Повторить загрузку</button></> : <p role="status">Загрузка списка…</p>}
  </main>;

  const query = search.trim().toLocaleLowerCase('ru');
  const mediaById = new Map(data.media.map(media => [media.id, media]));
  const visible = draft.reels.filter(reel => {
    if (onlyMissingAuthors && reel.author.trim()) return false;
    const filename = mediaById.get(reel.id)?.source || reel.src;
    return [filename, reel.author, ...reel.categories, ...reel.tags].join(' ').toLocaleLowerCase('ru').includes(query);
  });
  // Keep the draft in server order. Old rows without dates fall back to reverse catalogue order.
  const addedTime = (reel: Reel) => Date.parse(reel.addedAt ?? '') || 0;
  visible.reverse().sort((a, b) => addedTime(b) - addedTime(a));
  const pinned = visible.filter(reel => reel.pinned);
  const others = visible.filter(reel => !reel.pinned);
  const preparedCount = data.media.filter(media => media.prepared).length;
  const missingAuthors = draft.reels.filter(reel => !reel.author.trim()).length;
  const deleteDisabledReason = deletionBlockReason();
  const saveState = mergeConflicts.length ? `Нужно выбрать версии: ${mergeConflicts.length}` : saveError ? 'Ошибка сохранения' : saving ? 'Сохраняю…' : dirty ? 'Изменения ожидают сохранения…' : 'Все изменения сохранены';

  return <div className="admin">
    <header className="admin-header">
      <div><a className="brand" href="/" target="_blank" rel="noreferrer">Мышб <span>@lomeat</span></a><h1>Работы портфолио</h1></div>
      <div className="header-actions">
        <a className="preview-link" href="/" target="_blank" rel="noreferrer">Открыть портфолио ↗</a>
        <span className="save-state" title={saveState} data-error={Boolean(saveError)} aria-live="polite">{saveState}</span>
      </div>
    </header>
    <div className="messages" aria-live="polite">
      {error && <p className="error" role="alert">{error}</p>}
      {saveError && <div className="error save-error" role="alert">
        <span>{saveError}</span>
        <button type="button" disabled={saving || Boolean(busy) || merging || syncing || mergeConflicts.length > 0} onClick={() => void mergeChanges()}>{merging ? 'Объединяю…' : 'Объединить изменения'}</button>
        <button type="button" disabled={saving || Boolean(busy) || merging || syncing || mergeConflicts.length > 0} onClick={() => void retrySave()}>Повторить попытку</button>
        <button type="button" className="quiet" onClick={exportDraft}>Скачать черновик</button>
        <button type="button" className="quiet" disabled={saving || Boolean(busy) || merging || syncing} onClick={() => void discardDraft()}>Загрузить сохранённое</button>
      </div>}
      {mergeConflicts.length > 0 && <section className="merge-panel" aria-label="Выбор версий спорных полей">
        <h2>Спорные поля · {mergeConflicts.length}</h2>
        <p className="muted">Правки разных полей уже объединены. Здесь выберите нужную версию; после последнего выбора изменения сохранятся автоматически.</p>
        {mergeConflicts.map(conflict => {
          const labels: Record<string, string> = { title: 'Название', pinned: 'Закрепление', author: 'Автор', categories: 'Типы', tags: 'Теги', difficulty: 'Сложность', descriptionMarkdown: 'Описание', authors: 'Авторы' };
          const row = draft.reels.find(reel => reel.id === conflict.reelId);
          const localValue = conflict.reelId === null ? draft.options[conflict.field as keyof Options] : row?.[conflict.field as keyof Reel];
          const display = (value: unknown) => conflict.field === 'pinned' ? (value ? 'Закреплено' : 'Не закреплено') : Array.isArray(value) ? value.join(', ') || 'Не задано' : value == null || value === '' ? 'Не задано' : String(value);
          return <article className="merge-field" key={`${conflict.reelId ?? 'options'}:${conflict.field}`}>
            <h3>{conflict.reelId === null ? 'Общий список' : mediaById.get(conflict.reelId)?.source || 'Работа'} · {labels[conflict.field] || conflict.field}</h3>
            <div className="merge-versions">
              <div><p>{display(localValue)}</p><button type="button" disabled={saving || Boolean(busy) || merging || syncing} onClick={() => resolveConflict(conflict, 'local')}>Моя версия</button></div>
              <div><p>{display(conflict.server)}</p><button type="button" disabled={saving || Boolean(busy) || merging || syncing} onClick={() => resolveConflict(conflict, 'server')}>Сохранённая версия</button></div>
            </div>
          </article>;
        })}
      </section>}
    </div>
    {notice && <p className="success admin-notice" role="status">{notice}</p>}
    <main className="content">
        <section className="import-panel">
          <div><h2>Добавить видео</h2><p className="muted">Выберите видео одним пакетом. После загрузки подготовьте веб-копии, затем настройте работы.</p></div>
          <div className="import-actions">
            <input ref={fileInput} className="file-input" type="file" accept=".mp4,.mov,.m4v,.webm,video/mp4,video/quicktime,video/webm" multiple onChange={event => void upload(event)} />
            <button type="button" disabled={locked || dirty || saving} onClick={() => fileInput.current?.click()}>{busy === 'uploading' ? 'Загрузка файлов…' : 'Выбрать видео'}</button>
            <button type="button" disabled={locked || dirty || saving || preparedCount === data.media.length} onClick={() => void prepare()}>{running ? 'Подготовка идёт…' : 'Подготовить видео'}</button>
          </div>
          <p className="muted import-note">Подготовка обрабатывает только видео без готовой веб-копии. После проверки новой копии исходник удаляется автоматически. Настройки сохраняются сразу.</p>
          {uploadName && <p role="status">Загружается {uploadName}</p>}
          {uploads.length > 0 && <details><summary>Результат загрузки · {uploads.length}</summary><ul className="upload-results">{uploads.map((file, index) => <li key={index} className={file.error ? 'failed' : ''}>{file.name} — {file.error || 'загружен'}</li>)}</ul></details>}
          {(running || data.job.logs.length > 0 || data.job.error) && <details className="job" open={running}>
            <summary>{running ? 'Подготавливаю видео по очереди…' : data.job.error ? 'Подготовка завершилась с ошибкой' : 'Подготовка завершена'}</summary>
            <pre>{data.job.logs.join('\n') || 'Запускаю обработку…'}</pre>
          </details>}
        </section>
      <details className="authors-panel">
        <summary>Авторы · {draft.options.authors.length}</summary>
        <p className="muted">Удаление действует на все работы. Если осталось одно похожее имя, оно подставится автоматически; иначе автор будет снят, а карточки выделены.</p>
        <div className="pills author-library">{draft.options.authors.map(author => <span className="pill" key={author}><span>{author}</span><button className="pill-remove" type="button" disabled={locked} aria-label={`Удалить автора ${author} из всех работ и списка`} onClick={() => deleteAuthor(author)}><PillIcon kind="close" /></button></span>)}</div>
        <div className="new-option"><input aria-label="Новый автор в общем списке" value={newAuthor} disabled={locked} placeholder="Добавить автора" onChange={event => setNewAuthor(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && newAuthor.trim()) { event.preventDefault(); addOption('authors', newAuthor); setNewAuthor(''); } }} /><button type="button" disabled={locked || !newAuthor.trim()} onClick={() => { addOption('authors', newAuthor); setNewAuthor(''); }}>Добавить</button></div>
      </details>
      {(['categories', 'tags'] as const).map(kind => <VocabularyPanel key={kind} kind={kind} values={draft.options[kind]} disabled={locked} onCreate={value => addOption(kind, value)} onRename={(from, to) => editSharedVocabulary(kind, from, to)} onRemove={value => editSharedVocabulary(kind, value)} />)}
      <section className="catalog-tools" aria-label="Поиск и состояние работ">
        <label className="search">Найти работу<input type="search" value={search} placeholder="Имя файла, автор, тип или тег" onChange={event => setSearch(event.target.value)} /></label>
        <div className="catalog-counts"><span className="muted">{draft.reels.length} работ · {preparedCount} готовы к показу</span><button type="button" className={onlyMissingAuthors ? 'problem-filter active' : 'problem-filter'} aria-pressed={onlyMissingAuthors} onClick={() => setOnlyMissingAuthors(previous => !previous)}>Без автора: {missingAuthors}</button></div>
        <button className="quiet" disabled={locked} onClick={() => void syncCatalog()}>Обновить с диска</button>
      </section>
      {[
        { key: 'pinned', title: 'Закреплённые', reels: pinned },
        { key: 'others', title: 'Остальные видео', reels: others },
      ].map(group => group.reels.length > 0 && <section key={group.key} className="catalog-section" aria-labelledby={group.key}>
        <h2 id={group.key}>{group.key === 'others' && !pinned.length ? 'Видео' : group.title} · {group.reels.length}</h2>
        <div className="catalog">
          {group.reels.map(reel => <ReelCard key={reel.id} reel={reel} media={mediaById.get(reel.id)} options={draft.options} disabled={locked} deleteDisabledReason={deleteDisabledReason} deleting={deletingId === reel.id} onDelete={() => void deleteVideo(reel.id)} update={patch => updateReel(reel.id, patch)} addOption={(kind, value) => addOption(kind, value, reel.id)} />)}
        </div>
      </section>)}
      {!visible.length && <section className="no-reels"><h2>{draft.reels.length ? 'Работы не найдены' : 'Добавьте первую работу'}</h2><p className="muted">{draft.reels.length ? 'Измените запрос или выключите фильтр «Без автора».' : 'Загрузите видео, чтобы указать автора, типы, сложность и теги.'}</p></section>}
    </main>
  </div>;
}

createRoot(document.getElementById('root')!).render(<Admin />);
