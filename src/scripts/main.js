// Watches the page and rates whatever instructors the current university finds.

console.log("Rate This University Professor is active!");

let findProfessorsTimeout = null;
let staleCacheCleanup = Promise.resolve();
let ratingInProgress = false;
let rerunRequest = null;

function isExtensionOwnedNode(node) {
    return Boolean(
        node?.nodeType === Node.ELEMENT_NODE &&
        node.closest(".rtup-rating-popup, .rtup-page-link, .promotion-banner")
    );
}

/** True when a mutation only touches our injected UI (e.g. hover popup). */
function isExtensionOwnedMutation(mutation) {
    if (isExtensionOwnedNode(mutation.target)) {
        return true;
    }

    const changedNodes = [...mutation.addedNodes, ...mutation.removedNodes];
    if (changedNodes.length === 0) {
        return false;
    }

    return changedNodes.every(
        (node) => node.nodeType !== Node.ELEMENT_NODE || isExtensionOwnedNode(node)
    );
}

function scheduleFindProfessors() {
    clearTimeout(findProfessorsTimeout);
    findProfessorsTimeout = setTimeout(() => {
        tryFindingProfessors();
    }, 100);
}

// Rating a professor only changes attributes, which this doesn't observe, so it can keep
// watching while ratings load and never misses rows that are added in the meantime.
const observer = new MutationObserver(function(mutations) {
    if (extensionContextInvalidated || !isExtensionContextValid()) {
        handleInvalidatedExtensionContext();
        return;
    }

    // Hovering professors rewrites popup innerHTML; ignore those (and banner) mutations.
    if (mutations.every(isExtensionOwnedMutation)) {
        return;
    }

    detectUrlChange();
    scheduleFindProfessors();

    // Show promotion banner if it should be shown
    applyPromotionBanner();
});

function stopObserving() {
    observer.disconnect();
}

// Remove expired ratings, including professors the student never looks up again.
function cleanupStaleRatings() {
    if (extensionContextInvalidated || !isExtensionContextValid()) {
        return;
    }
    const now = Date.now();
    staleCacheCleanup = (async () => {
        try {
            const all = await chrome.storage.local.get(null);
            const staleKeys = Object.keys(all).filter((key) => isStaleRatingCacheEntry(all[key], now));
            if (staleKeys.length === 0) {
                return;
            }

            // Re-read so a rating refreshed after the first snapshot is kept.
            const current = await chrome.storage.local.get(staleKeys);
            const stillStale = staleKeys.filter((key) => isStaleRatingCacheEntry(current[key], now));
            if (stillStale.length > 0) {
                await chrome.storage.local.remove(stillStale);
            }
        } catch (err) {
            if (String(err?.message || err).includes("Extension context invalidated")) {
                handleInvalidatedExtensionContext();
                return;
            }
            console.error("Failed to clean up stale professor ratings:", err);
        }
    })();
}

async function tryFindingProfessors(options = {}) {
    const { forceRefresh = false } = options;

    // One pass at a time: a request during a pass runs once that pass is done.
    if (ratingInProgress) {
        rerunRequest = { forceRefresh: forceRefresh || Boolean(rerunRequest?.forceRefresh) };
        return;
    }

    ratingInProgress = true;
    try {
        await staleCacheCleanup;
        await get_rating(university.findInstructors(), { force: forceRefresh });
    } finally {
        ratingInProgress = false;
    }

    if (rerunRequest) {
        const next = rerunRequest;
        rerunRequest = null;
        await tryFindingProfessors(next);
    }
}

let lastKnownUrl = window.location.href;

function detectUrlChange() {
    const currentUrl = window.location.href;
    if (currentUrl === lastKnownUrl) {
        return;
    }

    lastKnownUrl = currentUrl;
    cleanupStaleRatings();

    // Run immediately and then again shortly after to catch async SPA renders.
    tryFindingProfessors({ forceRefresh: true });
    setTimeout(() => tryFindingProfessors({ forceRefresh: true }), 500);
    setTimeout(() => tryFindingProfessors({ forceRefresh: true }), 1500);
}

window.addEventListener("hashchange", detectUrlChange);
window.addEventListener("popstate", detectUrlChange);

const originalPushState = history.pushState;
history.pushState = function(...args) {
    const result = originalPushState.apply(this, args);
    detectUrlChange();
    return result;
};

const originalReplaceState = history.replaceState;
history.replaceState = function(...args) {
    const result = originalReplaceState.apply(this, args);
    detectUrlChange();
    return result;
};

cleanupStaleRatings();
observer.observe(document.body, {
    childList: true,
    subtree: true
});
// Rate anything that was on the page before the observer started.
scheduleFindProfessors();
