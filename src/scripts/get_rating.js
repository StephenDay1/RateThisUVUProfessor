// log all local storage data
// chrome.storage.local.get(null, (data) => console.log(data));

let sharedRatingPopup = null;
let sharedPopupHideTimeout = null;
let extensionContextInvalidated = false;
let findProfessorsTimeout = null;

/** True when this content script can still talk to the extension (false after reload/update). */
function isExtensionContextValid() {
    try {
        return Boolean(chrome.runtime?.id);
    } catch {
        return false;
    }
}

function handleInvalidatedExtensionContext() {
    if (extensionContextInvalidated) {
        return;
    }
    extensionContextInvalidated = true;
    try {
        observer.disconnect();
    } catch {
        // Observer may not exist yet during early init.
    }
    console.warn(
        "Rate This UVU Professor: extension was reloaded. Refresh this page to restore ratings."
    );
}

function escapeHTML(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}

function getSharedRatingPopup() {
    if (sharedRatingPopup) {
        return sharedRatingPopup;
    }

    sharedRatingPopup = document.createElement("div");
    sharedRatingPopup.className = "rtbyp-rating-popup";
    document.body.appendChild(sharedRatingPopup);
    return sharedRatingPopup;
}

function renderPopupContent(payload) {
    const popup = getSharedRatingPopup();
    const color = payload.score >= 4 ? "#7ff6c3" : payload.score >= 3 ? "#fff170" : payload.score > 0 ? "#ff9c9c" : "#cccccc";

    if (payload.score > 0 && payload.rating !== "N/A") {
        const tagsHTML = (payload.tags && payload.tags.length > 0)
            ? `<div class="rtbyp-tags-box">
                ${payload.tags.slice(0, 3).map((tag) => `<span class="rtbyp-tag">${escapeHTML(tag)}</span>`).join("")}
            </div>`
            : "";

        popup.innerHTML = `
            <div class="rtbyp-popup-top-row">
                <div class="rtbyp-score-box" style="background-color: ${color};">
                    ${payload.score.toFixed(1)}
                </div>
                <div class="rtbyp-info-panel">
                    <div class="rtbyp-info-item"><strong>Difficulty:</strong> ${escapeHTML(payload.difficulty || "N/A")}</div>
                    <div class="rtbyp-info-item"><strong>Would Take Again:</strong> ${escapeHTML(payload.wouldTakeAgain || "N/A")}</div>
                    <div class="rtbyp-info-item">Based on ${escapeHTML(payload.numRatings || 0)} ratings.</div>
                </div>
            </div>
            ${tagsHTML}
        `;
    } else {
        popup.innerHTML = `
            <div class="rtbyp-info-panel rtbyp-info-panel--centered">
                <p class="rtbyp-empty-title">No Rating Found</p>
                <p class="rtbyp-empty-subtitle">Click name to search manually.</p>
            </div>
        `;
    }
}

function bindProfessorInteractions(element) {
    if (element.dataset.rtbypBound === "true") {
        return;
    }

    const popup = getSharedRatingPopup();

    const updatePopupPosition = (event) => {
        popup.style.left = `${event.clientX}px`;
        popup.style.top = `${event.clientY - 32}px`;
    };

    const showPopup = (event) => {
        clearTimeout(sharedPopupHideTimeout);
        try {
            const payload = JSON.parse(element.dataset.rtbypPayload || "{}");
            renderPopupContent(payload);
            updatePopupPosition(event);
            popup.style.display = "flex";
            popup.style.opacity = "0";
            setTimeout(() => { popup.style.opacity = "1"; }, 10);
        } catch (err) {
            console.error("Failed to render popup payload:", err);
        }
    };

    const hidePopup = () => {
        clearTimeout(sharedPopupHideTimeout);
        popup.style.opacity = "0";
        sharedPopupHideTimeout = setTimeout(() => { popup.style.display = "none"; }, 400);
    };

    const openProfessorPage = (event) => {
        const url = element.dataset.rtbypUrl;
        if (!url) {
            return;
        }

        event.preventDefault();
        event.stopPropagation();
        window.open(url, "_blank", "noopener,noreferrer");
    };

    element.addEventListener("mouseenter", showPopup);
    element.addEventListener("mousemove", updatePopupPosition);
    element.addEventListener("mouseleave", hidePopup);
    element.addEventListener("click", openProfessorPage);
    element.style.cursor = "pointer";
    element.dataset.rtbypBound = "true";
}

function getProfessorDisplayName(element, force = false) {
    const existingNameSpan = element.querySelector("span");
    return (force && existingNameSpan ? existingNameSpan.textContent : element.textContent).trim();
}

async function get_rating(elements, options = {}) {
    const { force = false } = options;
    if (extensionContextInvalidated || !isExtensionContextValid()) {
        handleInvalidatedExtensionContext();
        return;
    }

    observer.disconnect(); // Stop observing while we update the page to avoid infinite loops
    
    for (const element of elements) {
        if (extensionContextInvalidated || !isExtensionContextValid()) {
            handleInvalidatedExtensionContext();
            break;
        }

        const professorName = getProfessorDisplayName(element, force);

        // Skip cells we already rated unless the name changed or a force refresh was requested.
        if (
            !force &&
            element.dataset.rtbypBound === "true" &&
            element.dataset.rtbypName === professorName
        ) {
            continue;
        }

        console.log("Professor Name:", professorName);
        if (professorName !== "Not Assigned" && professorName !== "TBD" && professorName !== "") {
            let score = 0;

            // 1. Check local storage first to save on API calls
            let professorCachedData;
            try {
                professorCachedData = await chrome.storage.local.get(professorName);
            } catch (err) {
                if (String(err?.message || err).includes("Extension context invalidated")) {
                    handleInvalidatedExtensionContext();
                    break;
                }
                throw err;
            }
            
            let professorData = null;
            let needsUpdate = true;

            // If we have data for this professor, check if it's stale.
            if (Object.keys(professorCachedData).length > 0) {
                const storedEntry = professorCachedData[professorName];
                // If data is older than 3 days, we update it
                const daysTilStale = 7;
                if (storedEntry.date && (Date.now() - storedEntry.date > 1000 * 60 * 60 * 24 * daysTilStale)) {
                    // console.log(`${professorName}: Cached data is older than ${daysTilStale} days. Updating...`);
                } else {
                    professorData = storedEntry;
                    needsUpdate = false;
                    // console.log(`Using cached data for ${professorName}:`, professorData);
                }
            }
            
            if (needsUpdate) {
                // 2. Fetch from RateMyProfessors via the Background Script
                console.log(`Searching RMP for: ${professorName}`);
                
                try {
                    // 20ms delay to obey RMP robots.txt crawl-delay
                    await new Promise(resolve => setTimeout(resolve, 20));

                    if (!isExtensionContextValid()) {
                        handleInvalidatedExtensionContext();
                        break;
                    }

                    const rawResponse = await new Promise((resolve, reject) => {
                        try {
                            chrome.runtime.sendMessage(
                                { action: "findProfessor", name: professorName },
                                (res) => {
                                    const lastError = chrome.runtime.lastError;
                                    if (lastError) {
                                        reject(new Error(lastError.message));
                                        return;
                                    }
                                    resolve(res);
                                }
                            );
                        } catch (err) {
                            reject(err);
                        }
                    });

                    const ratingData = rawResponse?.rating; 

                    // 1. Combine everything into one flat object
                    professorData = {
                        date: Date.now(),
                        // Calculate score once here so it's easily accessible later
                        score: (ratingData && ratingData.rating && ratingData.rating !== "N/A") 
                                ? parseFloat(ratingData.rating) 
                                : 0,
                        ...ratingData // This "spreads" all keys (id, department, url, etc.) into professorData
                    };

                    professorData.url = professorData.url || `https://www.ratemyprofessors.com/search/professors?q=${encodeURIComponent(professorName)}&sid=18458`; // Fallback to UVU search if direct profile URL isn't available

                    // console.log(`URL: ${professorData.url} | Rating for ${professorName}:`, professorData);

                    // 2. Cache the entire flattened object
                    if (professorData && professorData.rating && professorData.rating !== "N/A") {
                        await chrome.storage.local.set({ [professorName]: professorData });
                    }
                } catch (err) {
                    if (String(err?.message || err).includes("Extension context invalidated")) {
                        handleInvalidatedExtensionContext();
                        break;
                    }
                    console.error("Error communicating with background script:", err);
                    score = 0;
                }
            }

            // Determine color based on score
            const scoreValue = professorData?.score ?? 0;
            const color = scoreValue >= 4 ? "#7ff6c3" : scoreValue >= 3 ? "#fff170" : scoreValue > 0 ? "#ff9c9c" : "#cccccc";
            const profileUrl = professorData?.url || `https://www.ratemyprofessors.com/search/professors?q=${encodeURIComponent(professorName)}&sid=18458`;

            // Only apply visual score indicators to the existing element.
            element.style.borderLeft = `5px solid ${color}`;
            element.style.backgroundColor = '#f7f7f7';
            element.style.paddingLeft = "6px";
            element.style.paddingTop = "2px";
            element.style.paddingBottom = "2px";
            element.style.borderRadius = "4px";
            element.style.color = "#000";

            element.dataset.rtbypUrl = profileUrl;
            element.dataset.rtbypName = professorName;
            element.dataset.rtbypPayload = JSON.stringify({
                score: scoreValue,
                rating: professorData?.rating || "N/A",
                difficulty: professorData?.difficulty || "N/A",
                wouldTakeAgain: professorData?.wouldTakeAgain || "N/A",
                numRatings: professorData?.numRatings || 0,
                tags: Array.isArray(professorData?.tags) ? professorData.tags : []
            });

            bindProfessorInteractions(element);
        } else {
            // Remove the rating indicator if the professor name is not found
            element.style.borderLeft = "none";
            element.style.paddingLeft = "0";
            element.style.borderRadius = "0";
            element.style.paddingTop = "0";
            element.style.paddingBottom = "0";
            element.dataset.rtbypUrl = null;
            element.dataset.rtbypPayload = null;
            element.dataset.rtbypName = null;
            element.dataset.rtbypBound = null;
            element.style.cursor = "default";
            element.style.color = "#666";
            element.style.backgroundColor = "transparent";
        }
    }
    
    // Resume observing after updates are done (unless the extension was reloaded)
    if (!extensionContextInvalidated && isExtensionContextValid()) {
        observer.observe(document.body, {
            childList: true,
            subtree: true
        });
    }
}

console.log("Rate This UVU Professor is active!");

try {
    chrome.storage.onChanged.addListener((changes, areaName) => {
        if (extensionContextInvalidated || !isExtensionContextValid()) {
            handleInvalidatedExtensionContext();
            return;
        }
        if (areaName !== "local" || !changes.eliminateAlerts) {
            return;
        }
        eliminateAlerts = Boolean(changes.eliminateAlerts.newValue);
    });
} catch (err) {
    if (String(err?.message || err).includes("Extension context invalidated")) {
        handleInvalidatedExtensionContext();
    } else {
        throw err;
    }
}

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

observer.observe(document.body, {
    childList: true,
    subtree: true
});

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
    // if (fragment === "/") {
    //     // Dashboard / Home page
    //     // Check if registering for future term or viewing past term.
    //     const classListingElements = document.querySelectorAll(".cdSectionRoot");
    //     if (!classListingElements || classListingElements.length === 0) {
    //         return;
    //     }
    //     if (!forceRefresh && Array.from(classListingElements).some(el => el.attributes['rated-already'] && el.attributes['rated-already'].value === "true")) {
    //         return;
    //     }
    //     // console.log("Class listing elements found:", classListingElements);
    //     for (const el of classListingElements) {
    //         el.setAttribute("rated-already", "true");
    //     }
    //     const isRegistrationForFuture = classListingElements[0].closest('.cdRegCartDraggable') !== null;
    //     if (isRegistrationForFuture) {
    //         await get_rating(document.querySelectorAll(".cdSectionRoot > :nth-child(3 of .verticallyCentered)"), { force: forceRefresh });
    //     } else {
    //         await get_rating(document.querySelectorAll(".cdSectionRoot > :nth-child(3)"), { force: forceRefresh });
    //     }
    // } else if (fragment.includes("chooseASection")) {
    //     // Registration / Class search
    //     await get_rating(document.querySelectorAll(".sectionDetailsCol > h4"), { force: forceRefresh });
    // }
}

let lastKnownUrl = window.location.href;

function clearRatedAlreadyFlags() {
    const ratedSections = document.querySelectorAll(".cdSectionRoot[rated-already='true']");
    ratedSections.forEach((section) => section.removeAttribute("rated-already"));
}

function detectUrlChange() {
    const currentUrl = window.location.href;
    if (currentUrl === lastKnownUrl) {
        return;
    }

    lastKnownUrl = currentUrl;
    // console.log("URL changed, rerunning professor rating injection.");
    clearRatedAlreadyFlags();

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
