import { Icon, useCanvas } from '../common/ui';
import { count, pageLabel } from './format';
import type { useReader } from './useReader';
export function SourcePanel({
  reader,
  zoom,
}: {
  reader: ReturnType<typeof useReader>;
  zoom: () => void;
}) {
  const { current, image, busy, move } = reader;
  const viewer = useCanvas<HTMLButtonElement>(image?.canvas);
  if (!current) return null;
  const size = current.file.size;
  const pages = current.document.pages;
  const page = image?.page ?? 1;
  const dimensions = current.document.dimensions;
  return (
    <section id="source" className="panel">
      <header>
        <h2>
          <Icon name="file" />
          الملف الأصلي
        </h2>
      </header>
      <div className="preview">
        <div className="file-info">
          <div>
            <strong id="text-file-name" dir="auto">
              {current.file.name}
            </strong>
            <small id="metadata">
              <bdi dir="ltr">
                {size > 1048576 ? (size / 1048576).toFixed(1) + ' MB' : Math.ceil(size / 1024) + ' KB'}
              </bdi>
              {!dimensions && ' · ' + count(pages, 'page')}
            </small>
          </div>
          <button className="icon" id="clear" aria-label="إزالة الملف" onClick={reader.clear}>
            <Icon name="close" />
          </button>
        </div>
        <button id="viewer" ref={viewer} disabled={!image} onClick={zoom} aria-label="تكبير المعاينة">
          <span>
            <Icon name="expand" />
          </span>
        </button>
      </div>
      <footer id="actions">
        <div className="pager">
          <button
            className="icon"
            id="prev"
            hidden={pages < 2}
            disabled={busy || page <= 1}
            onClick={() => move(-1)}
            aria-label="الصفحة السابقة"
          >
            <Icon name="right" />
          </button>
          <span id="pages" dir={dimensions ? 'ltr' : 'rtl'}>
            {dimensions || pageLabel(page, pages)}
          </span>
          <button
            className="icon"
            id="text-next"
            hidden={pages < 2}
            disabled={busy || page >= pages}
            onClick={() => move(1)}
            aria-label="الصفحة التالية"
          >
            <Icon name="left" />
          </button>
        </div>
        {busy ? (
          <button id="text-stop" onClick={reader.stop}>
            <Icon name="stop" />
            إيقاف
          </button>
        ) : (
          <button id="retry" className="link" onClick={reader.retry}>
            <Icon name="retry" />
            إعادة القراءة
          </button>
        )}
      </footer>
    </section>
  );
}
