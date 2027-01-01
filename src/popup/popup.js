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

async function toggleUniversity(university, turnOn) {
  const permissions = { origins: university.origins };
  try {
    // The background script starts or stops the university when its permission changes.
    // Ask before awaiting anything else: browsers only allow this straight from a click.
    const changed = turnOn
      ? await chrome.permissions.request(permissions)
      : await chrome.permissions.remove(permissions);
    if (changed) {
      setStatus(turnOn
        ? `${university.name} is on.`
        : `${university.name} is off. Refresh any open registration pages.`);
    }
  } catch (e) {
    setStatus(`Could not change ${university.name}: ${e?.message ?? String(e)}`);
  }
  await renderUniversities();
}

async function renderUniversities() {
  const list = document.getElementById("universities");
  const rows = await Promise.all(UNIVERSITIES.map(async (university) => {
    const row = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = university.name;
    row.append(name);

    const isOn = await chrome.permissions.contains({ origins: university.origins });
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = isOn ? "Turn off" : "Turn on";
    button.setAttribute("aria-label", `${button.textContent} ${university.name}`);
    button.addEventListener("click", () => toggleUniversity(university, !isOn));
    row.append(button);
    return { row, isOn };
  }));
  list.replaceChildren(...rows.map(({ row }) => row));
  document.getElementById("universityHint").hidden = rows.some(({ isOn }) => isOn);
}

document.addEventListener("DOMContentLoaded", async () => {
  renderUniversities().catch((e) => setStatus(`Could not load universities: ${e?.message ?? String(e)}`));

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
