// Runs the extension on each university the student has turned on.
//
// Students only give access to their own university. It also means a new university can't
// make Chrome disable the extension, which it does when an update adds a required site.

function contentScriptFiles(university) {
    return {
        js: [
            `universities/${university.id}/${university.id}.js`,
            "banner/promotion-banner.js",
            "scripts/get_rating.js",
            "scripts/main.js"
        ],
        css: ["scripts/injected-styles.css"]
    };
}

// Start on pages that were already open when the student turned a university on.
async function startOnOpenTabs(university) {
    const { js, css } = contentScriptFiles(university);
    const tabs = await chrome.tabs.query({ url: university.matches });
    await Promise.all(tabs.map(async (tab) => {
        try {
            await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: css });
            await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: js });
        } catch (err) {
            console.warn(`Could not start on an open ${university.id} tab; refreshing it will:`, err);
        }
    }));
}

async function updateRegistrations({ startNow }) {
    const registered = new Set(
        (await chrome.scripting.getRegisteredContentScripts()).map((script) => script.id)
    );

    for (const university of UNIVERSITIES) {
        const allowed = await chrome.permissions.contains({ origins: university.origins });
        if (allowed && !registered.has(university.id)) {
            await chrome.scripting.registerContentScripts([{
                id: university.id,
                matches: university.matches,
                runAt: "document_end",
                ...contentScriptFiles(university)
            }]);
            if (startNow) {
                await startOnOpenTabs(university);
            }
        } else if (!allowed && registered.has(university.id)) {
            await chrome.scripting.unregisterContentScripts({ ids: [university.id] });
        }
    }
}

// One update at a time, so two events can't register the same university twice.
let registrationUpdate = Promise.resolve();

function syncUniversities(options = {}) {
    registrationUpdate = registrationUpdate
        .then(() => updateRegistrations({ startNow: Boolean(options.startNow) }))
        .catch((err) => console.error("Failed to update universities:", err));
    return registrationUpdate;
}

chrome.permissions.onAdded.addListener(() => syncUniversities({ startNow: true }));
chrome.permissions.onRemoved.addListener(() => syncUniversities());
chrome.runtime.onStartup.addListener(() => syncUniversities());
chrome.runtime.onInstalled.addListener(async ({ reason, previousVersion }) => {
    // Browsers drop registered scripts when the extension updates, so add them back.
    await syncUniversities();

    // Version 1 always ran on UVU, so its students may need to turn UVU on once.
    const cameFromVersion1 = reason === "update" && previousVersion?.startsWith("1.");
    if (reason !== "install" && !cameFromVersion1) {
        return;
    }
    const registered = await chrome.scripting.getRegisteredContentScripts();
    if (registered.length === 0) {
        await chrome.tabs.create({ url: chrome.runtime.getURL("popup/popup.html") });
    }
});
