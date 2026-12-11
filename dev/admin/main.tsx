import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { ChangeEvent } from 'react';
import './admin.css';
import { removeAuthor } from './metadata-editing.mjs';

type Difficulty = 'сложный' | 'средний' | 'простой';
type Options = { authors: string[]; categories: string[]; tags: string[] };
type Reel = {
  id: string;
  src: string;
  title: string;
  author: string;
  categories: string[];
  tags: string[];
  difficulty?: Difficulty;
  descriptionMarkdown: string;
};
type Portfolio = { revision: number; options: Options; reels: Reel[] };
type State = Portfolio & {
  media: { id: string; src: string; source: string; prepared: boolean }[];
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
    throw new Error(value.error || (response.status === 409
      ? 'Данные изменились в другой вкладке. Ваши правки сохранены в этой форме. Обновите список с диска перед повторным редактированием.'
      : 'Не удалось выполнить запрос.'));
  }
  return value;
}

function sameLabel(a: string, b: string) {
  return a.toLocaleLowerCase('ru') === b.toLocaleLowerCase('ru');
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
    <button ref={triggerButton} className={triggerClass} type="button" disabled={disabled} aria-label={label} aria-expanded={open} aria-controls={open ? dropdownId : undefined} onClick={() => setOpen(previous => !previous)}>{trigger}</button>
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

function ReelCard({ reel, media, options, disabled, update, addOption }: {
  reel: Reel; media?: State['media'][number]; options: Options; disabled: boolean;
  update: (patch: Partial<Reel>) => void;
  addOption: (kind: keyof Options, value: string) => void;
}) {
  const previewSrc = media?.prepared ? reel.src : media?.source ? '/videos/' + encodeURIComponent(media.source) : '';
  const missingAuthor = !reel.author.trim();
  const categoryOptions = options.categories.filter(option => !sameLabel(option, reel.author));
  return <article className={`reel-card${missingAuthor ? ' reel-card--error' : ''}`} aria-label={reel.title || 'Работа без названия'}>
    <Preview src={previewSrc} title={reel.title} />
    <div className="card-body">
      <div className="card-status"><span>{media?.prepared ? 'Готов к показу' : 'Нужна подготовка'}</span>{missingAuthor && <strong>Укажите автора</strong>}</div>
      <input className="card-title" aria-label={`Название ролика «${reel.title}»`} disabled={disabled} value={reel.title} placeholder="Название ролика" onChange={event => update({ title: event.target.value })} />
      <fieldset disabled={disabled}>
        <div className="card-field-label">Типы · автор первым</div>
        <div className="pills pills--categories">
          <AddChoice label="Выбрать автора" options={options.authors} selected={reel.author ? [reel.author] : []} onToggle={value => update({ author: sameLabel(value, reel.author) ? '' : value })} onCreate={value => addOption('authors', value)} disabled={disabled} trigger={reel.author || '+ Автор'} triggerClass={reel.author ? 'pill author-trigger' : 'pill author-trigger missing-author'} />
          {reel.categories.map(value => <span className="pill" key={value}><span>{value}</span><button type="button" className="pill-remove" aria-label={`Убрать тип ${value}`} onClick={() => update({ categories: reel.categories.filter(item => item !== value) })}>×</button></span>)}
          <AddChoice label="Типы ролика" options={categoryOptions} selected={reel.categories} onToggle={value => update({ categories: reel.categories.some(item => sameLabel(item, value)) ? reel.categories.filter(item => !sameLabel(item, value)) : [...reel.categories, value] })} onCreate={value => addOption('categories', value)} disabled={disabled} />
        </div>
        <div className="card-field-label">Выполненные работы</div>
        <div className="pills pills--tags">
          <select className="difficulty-pill" data-difficulty={reel.difficulty || ''} aria-label={`Сложность ролика «${reel.title}»`} value={reel.difficulty || ''} onChange={event => update({ difficulty: (event.target.value || undefined) as Difficulty | undefined })}><option value="">+ сложность</option><option value="простой">простой</option><option value="средний">средний</option><option value="сложный">сложный</option></select>
          {reel.tags.map(value => <span className="pill" key={value}><span>{value}</span><button type="button" className="pill-remove" aria-label={`Убрать тег ${value}`} onClick={() => update({ tags: reel.tags.filter(item => item !== value) })}>×</button></span>)}
          <AddChoice label="Теги выполненных работ" options={options.tags} selected={reel.tags} onToggle={value => update({ tags: reel.tags.some(item => sameLabel(item, value)) ? reel.tags.filter(item => !sameLabel(item, value)) : [...reel.tags, value] })} onCreate={value => addOption('tags', value)} disabled={disabled} />
        </div>
      </fieldset>
      <p className="source-name" title={media?.source || reel.src}>{media?.source || reel.src}</p>
    </div>
  </article>;
}

function Admin() {
  const [data, setData] = useState<State | null>(null);
  const [draft, setDraft] = useState<Portfolio | null>(null);
  const [search, setSearch] = useState('');
  const [onlyMissingAuthors, setOnlyMissingAuthors] = useState(false);
  const [busy, setBusy] = useState<'loading' | 'saving' | 'uploading' | ''>('loading');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [uploads, setUploads] = useState<UploadResult[]>([]);
  const [uploadName, setUploadName] = useState('');
  const [newAuthor, setNewAuthor] = useState('');
  const dirty = Boolean(draft && data && portfolioSignature(draft) !== portfolioSignature(data));
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const fileInput = useRef<HTMLInputElement>(null);
  const running = Boolean(data?.job.running);
  const locked = Boolean(busy || running);

  const adopt = (state: State) => {
    setData(state);
    setDraft({ revision: state.revision, options: state.options, reels: state.reels });
  };

  const refresh = async (initial = false) => {
    if (!initial && dirtyRef.current && !window.confirm('Загрузить данные с диска и сбросить несохранённые правки?')) return;
    setBusy('loading');
    setError('');
    setNotice('');
    try {
      const state = await request<State>('state');
      adopt(state);
      if (initial) {
        try {
          const saved = sessionStorage.getItem(DRAFT_KEY);
          if (saved) {
            const recovered = JSON.parse(saved) as { draft: Portfolio; base: Portfolio };
            if (recovered.draft?.reels && recovered.base?.reels && portfolioSignature(recovered.draft) !== portfolioSignature(state)) {
              setData({ ...state, revision: recovered.base.revision, options: recovered.base.options, reels: recovered.base.reels });
              setDraft(recovered.draft);
              setNotice('Восстановлены несохранённые изменения этой вкладки.');
              if (recovered.draft.revision !== state.revision) setError('Данные на диске изменились. Ваш черновик восстановлен. Обновите список с диска, если хотите начать с сохранённой версии.');
            } else sessionStorage.removeItem(DRAFT_KEY);
          }
        } catch { /* The editor also works when session storage is unavailable. */ }
      } else {
        try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* No persistent draft to clear. */ }
      }
    }
    catch (error) { setError(error instanceof Error ? error.message : 'Не удалось загрузить список.'); }
    finally { setBusy(''); }
  };

  useEffect(() => { void refresh(true); }, []);
  useEffect(() => {
    if (!data || !draft) return;
    try {
      if (dirty) sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ draft, base: { revision: data.revision, options: data.options, reels: data.reels } }));
      else sessionStorage.removeItem(DRAFT_KEY);
    } catch { /* The on-screen draft remains usable when storage is full or disabled. */ }
  }, [data, draft, dirty]);
  useEffect(() => {
    if (!running) return;
    let cancelled = false;
    let reading = false;
    const timer = window.setInterval(async () => {
      if (reading) return;
      reading = true;
      try {
        const state = await request<State>('state');
        if (cancelled) return;
        if (!dirtyRef.current) adopt(state);
        else setData(previous => previous ? { ...previous, media: state.media, job: state.job } : previous);
        if (state.job.error) setError(state.job.error);
      } catch (error) {
        if (!cancelled) setError(error instanceof Error ? error.message : 'Не удалось узнать статус подготовки.');
      } finally { reading = false; }
    }, 2000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [running]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  const updateReel = (reelId: string, patch: Partial<Reel>) => {
    setDraft(previous => previous ? { ...previous, reels: previous.reels.map(reel => reel.id === reelId ? { ...reel, ...patch } : reel) } : previous);
    setNotice('');
  };

  const addOption = (kind: keyof Options, value: string, reelId?: string) => {
    if (!draft) return;
    const cleaned = value.trim();
    if (!cleaned) return;
    const normalized = kind === 'authors' ? cleaned : cleaned.toLocaleLowerCase('ru');
    const existing = draft.options[kind].find(option => sameLabel(option, normalized));
    const chosen = existing || normalized;
    setDraft(previous => {
      if (!previous) return previous;
      const options = existing ? previous.options : { ...previous.options, [kind]: [...previous.options[kind], chosen] };
      const reels = previous.reels.map(reel => {
        if (reel.id !== reelId) return reel;
        if (kind === 'authors') return { ...reel, author: chosen };
        if (reel[kind].some(option => sameLabel(option, chosen))) return reel;
        return { ...reel, [kind]: [...reel[kind], chosen] };
      });
      return { ...previous, options, reels };
    });
    setNotice('');
  };

  const deleteAuthor = (author: string) => {
    if (!draft || locked) return;
    const result = removeAuthor(draft, author);
    setDraft(result.portfolio);
    setNotice(result.replacement
      ? `Автор «${author}» удалён. В ${result.affected} работах заменён на «${result.replacement}». Сохраните изменения.`
      : `Автор «${author}» удалён. В ${result.affected} работах автор снят — карточки выделены для настройки. Сохраните изменения.`);
  };

  const save = async () => {
    if (!draft || locked) return;
    setBusy('saving'); setError(''); setNotice('');
    try {
      adopt(await request<State>('state', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft) }));
      try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* No persistent draft to clear. */ }
      setNotice('Изменения сохранены в проекте.');
    } catch (error) { setError(error instanceof Error ? error.message : 'Не удалось сохранить изменения.'); }
    finally { setBusy(''); }
  };

  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length || locked || dirty) return;
    setBusy('uploading'); setError(''); setNotice(''); setUploads([]);
    const results: UploadResult[] = [];
    for (const file of files) {
      setUploadName(file.name);
      try {
        await request('upload?filename=' + encodeURIComponent(file.name), {
          method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file,
        });
        results.push({ name: file.name });
      } catch (error) { results.push({ name: file.name, error: error instanceof Error ? error.message : 'Ошибка загрузки' }); }
      setUploads([...results]);
    }
    try { adopt(await request<State>('state')); }
    catch (error) { setError(error instanceof Error ? error.message : 'Обновите список после загрузки.'); }
    setUploadName(''); setBusy('');
    const accepted = results.filter(result => !result.error).length;
    setNotice(accepted ? `Загружено файлов: ${accepted}. Запустите подготовку, чтобы добавить их в ленту.` : 'Новые файлы не добавлены. Посмотрите результат загрузки.');
  };

  const prepare = async () => {
    if (locked || dirty) return;
    setError(''); setNotice(''); setBusy('loading');
    try { adopt(await request<State>('prepare', { method: 'POST' })); }
    catch (error) { setError(error instanceof Error ? error.message : 'Не удалось начать подготовку.'); }
    finally { setBusy(''); }
  };

  if (!data || !draft) return <main className="startup">
    <h1>Работы портфолио</h1>
    {error ? <><p role="alert">{error}</p><button onClick={() => void refresh(true)}>Повторить загрузку</button></> : <p role="status">Загрузка списка…</p>}
  </main>;

  const query = search.trim().toLocaleLowerCase('ru');
  const visible = draft.reels.filter(reel => (!onlyMissingAuthors || !reel.author.trim()) && [reel.title, reel.author, ...reel.categories, ...reel.tags].join(' ').toLocaleLowerCase('ru').includes(query));
  const preparedCount = data.media.filter(media => media.prepared).length;
  const missingAuthors = draft.reels.filter(reel => !reel.author.trim()).length;
  const mediaById = new Map(data.media.map(media => [media.id, media]));

  return <div className="admin">
    <header className="admin-header">
      <div><a className="brand" href="/" target="_blank" rel="noreferrer">Мышб <span>@lomeat</span></a><h1>Работы портфолио</h1></div>
      <div className="header-actions">
        <a className="preview-link" href="/" target="_blank" rel="noreferrer">Открыть портфолио ↗</a>
        <span className="save-state" aria-live="polite">{dirty ? 'Есть несохранённые изменения' : 'Все изменения сохранены'}</span>
        <button className="primary" disabled={!dirty || locked} onClick={() => void save()}>{busy === 'saving' ? 'Сохраняю…' : 'Сохранить изменения'}</button>
      </div>
    </header>
    <div className="messages" aria-live="polite">
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="success" role="status">{notice}</p>}
    </div>
    <main className="content">
        <section className="import-panel">
          <div><h2>Добавить видео</h2><p className="muted">Выберите видео одним пакетом. После загрузки подготовьте веб-копии, затем настройте работы.</p></div>
          <div className="import-actions">
            <input ref={fileInput} className="file-input" type="file" accept=".mp4,.mov,.m4v,.webm,video/mp4,video/quicktime,video/webm" multiple onChange={event => void upload(event)} />
            <button type="button" disabled={locked || dirty} onClick={() => fileInput.current?.click()}>{busy === 'uploading' ? 'Загрузка файлов…' : 'Выбрать видео'}</button>
            <button type="button" disabled={locked || dirty || !data.media.some(media => !media.prepared)} onClick={() => void prepare()}>{running ? 'Подготовка идёт…' : 'Подготовить видео'}</button>
          </div>
          {dirty && <p className="muted import-note">Перед добавлением файлов сохраните изменения.</p>}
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
        <div className="pills author-library">{draft.options.authors.map(author => <span className="pill" key={author}><span>{author}</span><button className="pill-remove" type="button" disabled={locked} aria-label={`Удалить автора ${author} из всех работ и списка`} onClick={() => deleteAuthor(author)}>×</button></span>)}</div>
        <div className="new-option"><input aria-label="Новый автор в общем списке" value={newAuthor} disabled={locked} placeholder="Добавить автора" onChange={event => setNewAuthor(event.target.value)} onKeyDown={event => { if (event.key === 'Enter' && newAuthor.trim()) { event.preventDefault(); addOption('authors', newAuthor); setNewAuthor(''); } }} /><button type="button" disabled={locked || !newAuthor.trim()} onClick={() => { addOption('authors', newAuthor); setNewAuthor(''); }}>Добавить</button></div>
      </details>
      <section className="catalog-tools" aria-label="Поиск и состояние работ">
        <label className="search">Найти работу<input type="search" value={search} placeholder="Название, автор или тег" onChange={event => setSearch(event.target.value)} /></label>
        <div className="catalog-counts"><span className="muted">{draft.reels.length} работ · {preparedCount} готовы к показу</span><button type="button" className={onlyMissingAuthors ? 'problem-filter active' : 'problem-filter'} aria-pressed={onlyMissingAuthors} onClick={() => setOnlyMissingAuthors(previous => !previous)}>Без автора: {missingAuthors}</button></div>
        <button className="quiet" disabled={locked} onClick={() => void refresh()}>Обновить с диска</button>
      </section>
      <section className="catalog" aria-label="Каталог работ">
        {visible.map(reel => <ReelCard key={reel.id} reel={reel} media={mediaById.get(reel.id)} options={draft.options} disabled={locked} update={patch => updateReel(reel.id, patch)} addOption={(kind, value) => addOption(kind, value, reel.id)} />)}
      </section>
      {!visible.length && <section className="no-reels"><h2>{draft.reels.length ? 'Работы не найдены' : 'Добавьте первую работу'}</h2><p className="muted">{draft.reels.length ? 'Измените запрос или выключите фильтр «Без автора».' : 'Загрузите видео, чтобы заполнить название, автора и теги.'}</p></section>}
    </main>
  </div>;
}

createRoot(document.getElementById('root')!).render(<Admin />);
