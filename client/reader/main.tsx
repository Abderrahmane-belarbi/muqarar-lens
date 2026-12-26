import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Header, Icon } from '../common/ui';
import { ReaderDialogs } from './ReaderDialogs';
import { useReader } from './useReader';
import { SourcePanel } from './SourcePanel';
import { ResultPanel } from './ResultPanel';
import '../styles/base.css';

function Reader() {
  const reader = useReader();
  const [mode, setMode] = useState<'help' | 'settings' | 'zoom'>();
  return (
    <>
      <Header onHelp={() => setMode('help')} />
      <main className="wrap">
        <div className="heading">
          <div>
            <h1>Extract text</h1>
            <p>Turn images and PDFs into editable text.</p>
          </div>
          <button id="settings" className="outlined" onClick={() => setMode('settings')}>
            <Icon name="settings" />
            Settings
          </button>
        </div>
        <div className="grid grid-cols-1 min-[851px]:grid-cols-2 gap-4 min-[1001px]:gap-6">
          <SourcePanel reader={reader} zoom={() => setMode('zoom')} />
          <ResultPanel reader={reader} />
        </div>
        <div className="privacy">
          <Icon name="shield" />
          Files are processed locally and never leave your device.
        </div>
      </main>
      {mode && (
        <ReaderDialogs
          mode={mode}
          image={reader.image?.canvas}
          preferences={reader.settings}
          save={reader.save}
          close={() => setMode(undefined)}
        />
      )}
      {reader.toast && (
        <div id="toast" role="status">
          {reader.toast}
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById('root')!).render(<Reader />);
