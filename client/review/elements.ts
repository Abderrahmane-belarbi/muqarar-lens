// These controls are mounted by ReviewWorkspace before the review module loads.
type Controls = {
  regions: HTMLDialogElement;
  similar: HTMLDialogElement;
  loupe: HTMLDialogElement;
  'go-page': HTMLSelectElement;
  'batch-log': HTMLDetailsElement;
  angle: HTMLInputElement;
};
type Button =
  | 'live-sheet'
  | 'ccw'
  | 'cw'
  | 'straight'
  | 'delete-region'
  | 'undo'
  | 'restore'
  | 'smaller'
  | 'larger'
  | 'go-prev'
  | 'go-next'
  | 'approve'
  | 'skip-page'
  | 'done-review';
type Control<K> = K extends keyof Controls
  ? Controls[K]
  : K extends Button
    ? HTMLButtonElement
    : HTMLElement;

export function element<K extends string>(id: K): Control<K> {
  const node = document.getElementById(id);
  if (!node) throw new Error('Missing review control #' + id);
  return node as Control<K>;
}

export function whenClosed(dialog: HTMLDialogElement) {
  return new Promise<void>((resolve) =>
    dialog.addEventListener('close', () => resolve(), { once: true }),
  );
}
