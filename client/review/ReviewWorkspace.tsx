import { memo } from 'react';
import { Icon } from '../common/ui';

// The canvas controller owns these descendants for the lifetime of this screen.
// Keep its workspace stable while OCR progress and register rows change.
export const LivePanel = memo(function LivePanel() {
  return (
    <>
      <div id="live-home">
        <section id="monitor" hidden aria-label="متابعة الاستخراج">
          <div className="live-bar">
            <div className="live-heading">
              <strong id="live-stage" role="status">
                جارٍ التجهيز
              </strong>
              <bdi id="live-source"></bdi>
            </div>
            <div className="clocks">
              <div>
                وقت المقرر<bdi id="page-clock">00:00.0</bdi>
              </div>
              <div>
                الوقت الكلي<bdi id="batch-clock">00:00.0</bdi>
              </div>
            </div>
            <button id="toggle-live" aria-expanded="true">
              طيّ العرض
            </button>
          </div>
          <div className="live-body" hidden>
            <div className="live-column">
              <h3>
                الحقول المستخرجة <span id="field-count"></span>
              </h3>
              <div id="live-fields"></div>
            </div>
            <div className="live-column">
              <h3>
                القصاصات <small>اضغط للتكبير</small>
              </h3>
              <div id="live-crops"></div>
            </div>
            <div className="live-column">
              <h3>الصفحة الكاملة</h3>
              <button id="live-sheet" aria-label="تكبير الصفحة الكاملة"></button>
            </div>
          </div>
        </section>
      </div>
      <details id="batch-log" hidden>
        <summary>تفاصيل المعالجة</summary>
        <ul id="log-lines"></ul>
      </details>
    </>
  );
});
export const ReviewWorkspace = memo(function ReviewWorkspace() {
  return (
    <>
      <dialog id="similar" aria-labelledby="similar-title">
        <header>
          <h2 id="similar-title">تشابه بصري محتمل</h2>
        </header>
        <div>
          <p id="similar-file"></p>
          <p id="match-info"></p>
          <div id="similar-page"></div>
          <small>قد تتشابه نماذج مختلفة. قارن الرقم والتاريخ قبل تخطّي الصفحة.</small>
        </div>
        <footer>
          <button id="similar-stop">إيقاف</button>
          <button id="same" className="outlined">
            تخطّي المكرّر
          </button>
          <button id="different" className="primary">
            استخراج كصفحة جديدة
          </button>
        </footer>
      </dialog>
      <dialog id="regions" aria-labelledby="regions-title">
        <header>
          <div className="region-heading">
            <h2 id="regions-title">مراجعة التحديدات</h2>
            <bdi id="page-source"></bdi>
          </div>
          <div className="pager-obb">
            <button className="outlined" id="go-prev">
              السابق
            </button>
            <select aria-label="انتقل إلى صفحة" id="go-page"></select>
            <button className="outlined" id="go-next">
              التالي
            </button>
          </div>
          <div id="review-clock">
            <span>الوقت الكلي</span>
            <bdi id="review-elapsed">00:00.0</bdi>
          </div>
          <button id="watch-live" hidden className="outlined">
            متابعة القراءة
          </button>
          <button id="abort-review" className="icon" aria-label="إيقاف المراجعة">
            <Icon name="close" />
          </button>
        </header>
        <div id="region-work">
          <aside id="region-controls">
            <h3>حقول الصفحة</h3>
            <div id="region-list"></div>
            <div className="angle-tools" dir="ltr">
              <button id="ccw" className="outlined" aria-label="تدوير يسارًا نصف درجة">
                −0.5°
              </button>
              <input
                type="number"
                min="-180"
                max="180"
                step="0.1"
                id="angle"
                aria-label="زاوية التحديد بالدرجات"
              />
              <button id="cw" className="outlined" aria-label="تدوير يمينًا نصف درجة">
                +0.5°
              </button>
            </div>
            <div id="region-buttons">
              <button id="straight">تسوية</button>
              <button id="undo">تراجع</button>
              <button id="delete-region">حذف</button>
            </div>
            <button className="outlined" id="restore">
              استعادة تحديدات YOLO
            </button>
            <div className="crop-title">القصاصة المرسلة للقراءة</div>
            <div id="crop-view"></div>
            <p id="draw-hint"></p>
          </aside>
          <div id="workspace">
            <div id="sheet-tools">
              <strong id="page-state"></strong>
              <div dir="ltr">
                <button id="smaller" aria-label="تصغير">
                  −
                </button>
                <button id="fit">احتواء</button>
                <button id="larger" aria-label="تكبير">
                  +
                </button>
              </div>
            </div>
            <p id="region-alert" hidden></p>
            <div id="desk" dir="ltr">
              <div id="paper">
                <div id="layer"></div>
              </div>
            </div>
          </div>
          <div id="live-dock" hidden></div>
        </div>
        <footer>
          <div role="status">
            <strong id="approved-count"></strong>
            <small id="read-progress"></small>
          </div>
          <div className="pager-obb">
            <button id="skip-page">تخطّي الصفحة</button>
            <button id="done-review" className="outlined">
              إنهاء المراجعة
            </button>
            <button id="approve" className="primary">
              اعتماد والتالي
            </button>
          </div>
        </footer>
      </dialog>
      <dialog id="loupe" aria-labelledby="loupe-title">
        <header>
          <h2 id="loupe-title"></h2>
          <button id="loupe-close" className="outlined">
            إغلاق
          </button>
        </header>
        <div id="loupe-content" dir="ltr"></div>
      </dialog>
    </>
  );
});
