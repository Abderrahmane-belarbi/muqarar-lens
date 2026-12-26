// The browser retries only a busy response received before the first token.
export const readerBusy = 'Nuqta is reading another page. Retry in a moment.';

// Network chunks can split both UTF-8 characters and JSON lines.
export async function* responseLines(response: Response) {
  if (!response.body) throw Error('Empty response stream');
  let pending = '';
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    const lines = (pending + chunk).split('\n');
    pending = lines.pop() ?? '';
    yield* lines;
  }
}
