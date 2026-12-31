// The translator that is built into Chrome on computers (and newer Android phones). It is free,
// needs no key, and the text stays on the device. Other browsers do not have it.

/** Can this browser translate this pair by itself? */
export async function canChromeTranslate(from, to) {
  try {
    return 'Translator' in globalThis && await globalThis.Translator.availability({ sourceLanguage: from, targetLanguage: to }) !== 'unavailable';
  } catch { return false; }
}

export async function chromeTranslate(lines, { from, to, onStatus = () => {} }) {
  const translator = await globalThis.Translator.create({
    sourceLanguage: from,
    targetLanguage: to,
    monitor: (m) => m.addEventListener('downloadprogress', (e) => onStatus(`Downloading Chrome’s translator… ${Math.round(e.loaded * 100)}%`)),
  });
  try {
    const out = [];
    for (const line of lines) {
      onStatus(`Translating… ${out.length} of ${lines.length} lines`);
      out.push((await translator.translate(line)).trim());
    }
    return out;
  } finally { translator.destroy?.(); }
}
