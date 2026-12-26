import { useLayoutEffect, useRef } from 'react';
import { Modal, Icon } from '../common/ui';
import type { Settings } from './extract';

type Props = {
  mode: 'help' | 'settings' | 'zoom';
  preferences: Settings;
  image?: HTMLCanvasElement;
  save: (value: Settings) => void;
  close: () => void;
};
export function ReaderDialogs({ mode, preferences, image, save, close }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (!canvas.current || !image) return;
    canvas.current.width = image.width;
    canvas.current.height = image.height;
    canvas.current.getContext('2d')?.drawImage(image, 0, 0);
  }, [image]);
  const heading = { zoom: 'File preview', settings: 'OCR settings', help: 'Using Muqarar Lens' }[mode];
  const id = { zoom: 'zoom', settings: 'options', help: 'instructions' }[mode];
  return (
    <Modal id={id} label={heading} close={close}>
      <header>
        <h2 id={mode + '-title'}>{heading}</h2>
        <button className="icon close" aria-label="Close" onClick={close}>
          <Icon name="close" />
        </button>
      </header>
      {mode === 'zoom' && (
        <div>
          <canvas ref={canvas} onClick={(e) => e.currentTarget.classList.toggle('full')} />
        </div>
      )}
      {mode === 'help' && (
        <div className="guide">
          <h3>Choose a file</h3>
          <p>
            Drop a file, browse your device or paste an image with Ctrl + V. Extraction starts
            automatically. Use an unlocked PDF to read all its pages.
          </p>
          <h3>Read and review</h3>
          <p>
            Nuqta 4B specializes in Arabic. Scanned pages can take several minutes on a CPU. Check names,
            numbers and diacritics against the preview.
          </p>
          <h3>Save your text</h3>
          <p>
            Edit the result, copy it or download a TXT file. All PDF pages appear in one editor. Save
            your changes before replacing the file.
          </p>
        </div>
      )}
      {mode === 'settings' && (
        <form
          id="preferences"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            save({ quality: form.get('quality') as Settings['quality'], native: form.has('native') });
            close();
          }}
        >
          <fieldset>
            <legend>Recognition quality</legend>
            {[
              ['fast', 'Fast', 'Lower resolution for clear, large print.'],
              ['balanced', 'Balanced', 'Original detail for smaller images. Best for everyday use.'],
              ['detail', 'High detail', 'Up to 2.4 megapixels for small print. Takes longer.'],
            ].map(([key, name, hint]) => (
              <label key={key}>
                <input
                  type="radio"
                  name="quality"
                  value={key}
                  defaultChecked={preferences.quality === key}
                />
                <span>
                  {name}
                  <small>{hint}</small>
                </span>
              </label>
            ))}
          </fieldset>
          <label>
            <input type="checkbox" name="native" defaultChecked={preferences.native} />
            <span>
              Use selectable PDF text
              <small>
                Skip OCR on pages with readable text. Turn this off for pages that mix scans and text.
              </small>
            </span>
          </label>
          <button className="primary" value="save">
            Save settings
          </button>
        </form>
      )}
    </Modal>
  );
}
