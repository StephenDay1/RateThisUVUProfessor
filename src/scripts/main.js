console.log("Rate This UVU Professor is active!");

let findProfessorsTimeout = null;
let staleCacheCleanup = Promise.resolve();

function isExtensionOwnedNode(node) {
    if (!node || node.nodeType !== Node.ELEMENT_NODE) {
        return false;
    }
    return Boolean(
        node.classList?.contains("rtbyp-rating-popup") ||
        node.closest?.(".rtbyp-rating-popup") ||
        node.classList?.contains("promotion-banner") ||
        node.closest?.(".promotion-banner")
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

// Function declarations so get_rating.js can pause observation while it edits the page.
function pauseObserver() {
    observer.disconnect();
}

function resumeObserver() {
    if (extensionContextInvalidated || !isExtensionContextValid()) {
        return;
    }
    observer.observe(document.body, {
        childList: true,
        subtree: true
    });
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

cleanupStaleRatings();
resumeObserver();

function getCourseProfessorCells() {
    const professorCells = [];

    for (const row of document.querySelectorAll("tr")) {
        // Instructor and meeting-place both use hideOnMobileCss; instructor is always first.
        const hideOnMobileCells = row.querySelectorAll(":scope > .css-1p12g40-cellCss-hideOnMobileCss");
        if (hideOnMobileCells.length === 0) {
            continue;
        }

        professorCells.push(hideOnMobileCells[0]);

        // Clear rating chrome from meeting-place cells if an older build tagged them.
        for (let i = 1; i < hideOnMobileCells.length; i++) {
            const cell = hideOnMobileCells[i];
            if (cell.dataset.rtbypBound !== "true") {
                continue;
            }
            const clean = cell.cloneNode(true);
            clean.removeAttribute("data-rtbyp-url");
            clean.removeAttribute("data-rtbyp-payload");
            clean.removeAttribute("data-rtbyp-name");
            clean.removeAttribute("data-rtbyp-bound");
            clean.style.borderLeft = "";
            clean.style.backgroundColor = "";
            clean.style.paddingLeft = "";
            clean.style.paddingTop = "";
            clean.style.paddingBottom = "";
            clean.style.borderRadius = "";
            clean.style.color = "";
            clean.style.cursor = "";
            cell.replaceWith(clean);
        }
    }

    return professorCells;
}

async function tryFindingProfessors(options = {}) {
    await staleCacheCleanup;
    const { forceRefresh = false } = options;
    const path = window.location.pathname;
    if (path.includes("courses/")) {
        console.log("courses");
        const professorCells = getCourseProfessorCells();
        console.log(professorCells);
        await get_rating(professorCells, { force: forceRefresh });
        return;
    } else if (path.includes("schedules/") || path.includes("currentschedule") || path.includes("cart")) {
        console.log("schedules");
        // const professorCells = getScheduleProfessorCells();
        const professorCells = document.querySelectorAll(".css-14x2cgx-tabletDescrCss-descrCss > :nth-child(2)");
        console.log(professorCells);
        await get_rating(professorCells, { force: forceRefresh });
        return;
    }
}

let lastKnownUrl = window.location.href;

function detectUrlChange() {
    const currentUrl = window.location.href;
    if (currentUrl === lastKnownUrl) {
        return;
    }

    lastKnownUrl = currentUrl;
    // console.log("URL changed, rerunning professor rating injection.");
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
