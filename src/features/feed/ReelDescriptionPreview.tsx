import { useLayoutEffect, useRef, useState } from 'react';
import type { MouseEventHandler } from 'react';
import { fitDescription } from './fitDescription.mjs';

const label = 'Что было сделано';

function ReadMore() {
  return <span className="reel-info__suffix">… <span className="reel-info__more">читать дальше</span></span>;
}

export function ReelDescriptionPreview({ title, text, onOpen }: {
  title: string;
  text: string;
  onOpen: MouseEventHandler<HTMLButtonElement>;
}) {
  const block = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const probeText = useRef<HTMLSpanElement>(null);
  const [fitted, setFitted] = useState<{ source: string; text: string; truncated: boolean }>();

  useLayoutEffect(() => {
    const element = block.current;
    const measuring = probe.current;
    const measuredText = probeText.current;
    if (!text || !element || !measuring || !measuredText) return;

    const fit = () => {
      const lineHeight = parseFloat(getComputedStyle(measuring).lineHeight);
      if (!lineHeight || !element.clientWidth) return;

      const next = fitDescription(text, (prefix, withSuffix) => {
        measuredText.textContent = prefix;
        measuring.toggleAttribute('data-suffix', withSuffix);
        return Math.round(measuring.getBoundingClientRect().height / lineHeight);
      });
      setFitted(current => (
        current?.source === text && current.text === next.text && current.truncated === next.truncated
          ? current
          : { source: text, ...next }
      ));
    };

    let lastWidth = element.getBoundingClientRect().width;
    fit();
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width === lastWidth) return;
      lastWidth = entry.contentRect.width;
      fit();
    });
    observer.observe(element);
    document.fonts.addEventListener('loadingdone', fit);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', fit);
    };
  }, [text]);

  const result = fitted?.source === text ? fitted : { text, truncated: false };
  const details = <>
    <span className="reel-info__heading">
      <span className="reel-info__title">{title}</span>
      {text && <span className="reel-info__label">{label}</span>}
    </span>
    {text && <span className="reel-info__excerpt">
      <span>{result.text}</span>{result.truncated && <ReadMore />}
    </span>}
  </>;

  return <div ref={block} className="reel-info__preview">
    {result.truncated ? <button
      type="button"
      className="reel-info__preview-button"
      aria-haspopup="dialog"
      aria-label={`${title} — ${label}, читать дальше`}
      onClick={onOpen}
    >{details}</button> : details}
    {text && <span ref={probe} className="reel-info__excerpt reel-info__measure" aria-hidden="true">
      <span ref={probeText} /><ReadMore />
    </span>}
  </div>;
}
