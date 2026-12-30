// Összeköti a játék oldalán futó szkriptet a kiegészítő háttérrészével.
window.addEventListener('message', async (e) => {
  const id = e.data?.sfAlbumKeres;
  if (e.source !== window || typeof id !== 'string') return;
  const reply = (data) => window.postMessage({ ...data, sfAlbumValasz: id }, location.origin);
  reply({ ack: true });
  try {
    reply(await browser.runtime.sendMessage({ ident: String(e.data.ident), known: Number(e.data.known) || 0 }));
  } catch (err) {
    reply({ error: String(err?.message ?? err) });
  }
});
