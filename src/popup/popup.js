function setStatus(message) {
  const el = document.getElementById("status");
  if (!el) return;
  el.textContent = message ?? "";
}

function isCachedProfessorEntry(value) {
  return Boolean(value) && typeof value === "object" && typeof value.date === "number";
}

async function refreshCacheUI() {
  const button = document.getElementById("clearCacheButton");

  const all = await chrome.storage.local.get(null);
  const count = Object.values(all).filter(isCachedProfessorEntry).length;

  if (button) {
    button.textContent = `Clear cached ratings (${count})`;
    button.style.display = count > 0 ? "block" : "none";
  }
}

async function clearCache() {
  const button = document.getElementById("clearCacheButton");
  if (button) button.disabled = true;

  try {
    const before = await chrome.storage.local.get(null);
    const keysToRemove = Object.entries(before)
      .filter(([, value]) => isCachedProfessorEntry(value))
      .map(([key]) => key);

    if (keysToRemove.length > 0) {
      await chrome.storage.local.remove(keysToRemove);
    }

    await refreshCacheUI();
    setStatus(
      keysToRemove.length === 0
        ? "Cache already empty."
        : `Cleared ${keysToRemove.length} cached rating${keysToRemove.length === 1 ? "" : "s"}.`
    );
  } catch (e) {
    setStatus(`Failed to clear cache: ${e?.message ?? String(e)}`);
  } finally {
    if (button) button.disabled = false;
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  try {
    await refreshCacheUI();
  } catch (e) {
    const button = document.getElementById("clearCacheButton");
    if (button) button.style.display = "none";
    setStatus(`Could not read cache: ${e?.message ?? String(e)}`);
  }

  const button = document.getElementById("clearCacheButton");
  if (button) button.addEventListener("click", clearCache);
});
