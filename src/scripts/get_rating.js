// log all local storage data
// chrome.storage.local.get(null, (data) => console.log(data));

let sharedRatingPopup = null;
let sharedPopupHideTimeout = null;
let extensionContextInvalidated = false;

// Elements that already have our listeners. A WeakSet rather than a data attribute, because
// pages can clone an element and its attributes without its listeners.
const boundElements = new WeakSet();

const UNASSIGNED_NAMES = new Set(["", "Not Assigned", "TBD", "TBA", "Staff"]);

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
        stopObserving();
    } catch {
        // Observer may not exist yet during early init.
    }
    console.warn(
        "Rate This University Professor: extension was reloaded. Refresh this page to restore ratings."
    );
}

function ratingCacheTtlMs() {
    return 7 * 24 * 60 * 60 * 1000;
}

// Ratings are the only stored objects with a numeric date; settings are plain values.
function isCachedProfessorEntry(value) {
    return Boolean(value) && typeof value === "object" && typeof value.date === "number";
}

function isStaleRatingCacheEntry(value, now = Date.now()) {
    return isCachedProfessorEntry(value) && (now - value.date > ratingCacheTtlMs());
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
    sharedRatingPopup.className = "rtup-rating-popup";
    document.body.appendChild(sharedRatingPopup);
    return sharedRatingPopup;
}

function renderPopupContent(payload) {
    const popup = getSharedRatingPopup();
    const color = payload.score >= 4 ? "#7ff6c3" : payload.score >= 3 ? "#fff170" : payload.score > 0 ? "#ff9c9c" : "#cccccc";

    if (payload.score > 0 && payload.rating !== "N/A") {
        const tagsHTML = (payload.tags && payload.tags.length > 0)
            ? `<div class="rtup-tags-box">
                ${payload.tags.slice(0, 3).map((tag) => `<span class="rtup-tag">${escapeHTML(tag)}</span>`).join("")}
            </div>`
            : "";

        popup.innerHTML = `
            <div class="rtup-popup-top-row">
                <div class="rtup-score-box" style="background-color: ${color};">
                    ${payload.score.toFixed(1)}
                </div>
                <div class="rtup-info-panel">
                    <div class="rtup-info-item"><strong>Difficulty:</strong> ${escapeHTML(payload.difficulty || "N/A")}</div>
                    <div class="rtup-info-item"><strong>Would Take Again:</strong> ${escapeHTML(payload.wouldTakeAgain || "N/A")}</div>
                    <div class="rtup-info-item">Based on ${escapeHTML(payload.numRatings || 0)} ratings.</div>
                </div>
            </div>
            ${tagsHTML}
        `;
    } else {
        popup.innerHTML = `
            <div class="rtup-info-panel rtup-info-panel--centered">
                <p class="rtup-empty-title">No Rating Found</p>
                <p class="rtup-empty-subtitle">${escapeHTML(university.noRatingHint)}</p>
            </div>
        `;
    }
}

function bindProfessorInteractions(element, isBox) {
    if (boundElements.has(element)) {
        return;
    }
    boundElements.add(element);

    const popup = getSharedRatingPopup();

    const updatePopupPosition = (event) => {
        popup.style.left = `${event.clientX}px`;
        popup.style.top = `${event.clientY - 32}px`;
    };

    const showPopup = (event) => {
        if (!element.dataset.rtupPayload) {
            return;
        }
        clearTimeout(sharedPopupHideTimeout);
        try {
            const payload = JSON.parse(element.dataset.rtupPayload || "{}");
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
        const url = element.dataset.rtupUrl;
        if (!url) {
            return;
        }

        // A box only adds to the page: links inside it, and its own clicks, still work.
        if (isBox) {
            if (!event.target.closest("a, button")) {
                window.open(url, "_blank", "noopener,noreferrer");
            }
            return;
        }

        // Immediate, so the page's own click handler on the same element doesn't run too.
        event.preventDefault();
        event.stopImmediatePropagation();
        window.open(url, "_blank", "noopener,noreferrer");
    };

    element.addEventListener("mouseenter", showPopup);
    element.addEventListener("mousemove", updatePopupPosition);
    element.addEventListener("mouseleave", hidePopup);
    element.addEventListener("click", openProfessorPage, true);
}

function ratingCacheKey(professorName) {
    return `${university.id}:${professorName}`;
}

function professorSearchUrl(professorName) {
    return `https://www.ratemyprofessors.com/search/professors?q=${encodeURIComponent(professorName)}&sid=${university.rmpSchoolId}`;
}

/** A professor's Rate My Professors profile URL, or null if they don't have one. */
async function findProfessorPage(professorName) {
    try {
        const cacheKey = ratingCacheKey(professorName);
        const stored = (await chrome.storage.local.get(cacheKey))[cacheKey];
        if (stored?.url) {
            return stored.url;
        }
        const response = await chrome.runtime.sendMessage({
            action: "findProfessor",
            name: professorName,
            schoolId: university.rmpSchoolId
        });
        return response?.rating?.url || null;
    } catch (err) {
        console.error("Could not find the professor's page:", err);
        return null;
    }
}

/** Rates a list of { element, name, isBox } from the current university's findInstructors(). */
async function get_rating(instructors, options = {}) {
    const { force = false } = options;
    if (extensionContextInvalidated || !isExtensionContextValid()) {
        handleInvalidatedExtensionContext();
        return;
    }

    // Professors looked up in this pass, so one without a rating isn't fetched once per row.
    const lookedUp = new Map();

    for (const { element, name: professorName, isBox = false } of instructors) {
        // The page may have replaced this row while earlier ratings were loading.
        if (!element.isConnected) {
            continue;
        }

        if (extensionContextInvalidated || !isExtensionContextValid()) {
            handleInvalidatedExtensionContext();
            break;
        }

        // Skip cells we already rated unless the name changed or a force refresh was requested.
        if (
            !force &&
            boundElements.has(element) &&
            element.dataset.rtupName === professorName
        ) {
            continue;
        }

        if (!UNASSIGNED_NAMES.has(professorName)) {
            const cacheKey = ratingCacheKey(professorName);

            // 1. Check local storage first to save on API calls
            let professorCachedData;
            try {
                professorCachedData = await chrome.storage.local.get(cacheKey);
            } catch (err) {
                if (String(err?.message || err).includes("Extension context invalidated")) {
                    handleInvalidatedExtensionContext();
                    break;
                }
                throw err;
            }
            
            let professorData = null;
            let needsUpdate = true;

            // Entries older than 7 days are ignored and fetched again.
            if (Object.keys(professorCachedData).length > 0) {
                const storedEntry = professorCachedData[cacheKey];
                if (!isStaleRatingCacheEntry(storedEntry)) {
                    professorData = storedEntry;
                    needsUpdate = false;
                    // console.log(`Using cached data for ${professorName}:`, professorData);
                }
            }
            
            if (needsUpdate && lookedUp.has(professorName)) {
                professorData = lookedUp.get(professorName);
                needsUpdate = false;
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
                                { action: "findProfessor", name: professorName, schoolId: university.rmpSchoolId },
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

                    professorData.url = professorData.url || professorSearchUrl(professorName);
                    lookedUp.set(professorName, professorData);

                    // console.log(`URL: ${professorData.url} | Rating for ${professorName}:`, professorData);

                    // 2. Cache the entire flattened object
                    if (professorData && professorData.rating && professorData.rating !== "N/A") {
                        await chrome.storage.local.set({ [cacheKey]: professorData });
                    }
                } catch (err) {
                    if (String(err?.message || err).includes("Extension context invalidated")) {
                        handleInvalidatedExtensionContext();
                        break;
                    }
                    console.error("Error communicating with background script:", err);
                }
            }

            // Determine color based on score
            const scoreValue = professorData?.score ?? 0;
            const color = scoreValue >= 4 ? "#7ff6c3" : scoreValue >= 3 ? "#fff170" : scoreValue > 0 ? "#ff9c9c" : "#cccccc";
            const profileUrl = professorData?.url || professorSearchUrl(professorName);

            // Only apply visual score indicators to the existing element.
            element.style.backgroundColor = '#f7f7f7';
            element.style.cursor = "pointer";
            if (isBox) {
                // An inset bar, so the page's own spacing and columns don't move.
                element.style.boxShadow = `inset 5px 0 0 ${color}`;
            } else {
                element.style.borderLeft = `5px solid ${color}`;
                element.style.paddingLeft = "6px";
                element.style.paddingTop = "2px";
                element.style.paddingBottom = "2px";
                element.style.borderRadius = "4px";
                element.style.color = "#000";
            }

            element.dataset.rtupUrl = profileUrl;
            element.dataset.rtupName = professorName;
            element.dataset.rtupPayload = JSON.stringify({
                score: scoreValue,
                rating: professorData?.rating || "N/A",
                difficulty: professorData?.difficulty || "N/A",
                wouldTakeAgain: professorData?.wouldTakeAgain || "N/A",
                numRatings: professorData?.numRatings || 0,
                tags: Array.isArray(professorData?.tags) ? professorData.tags : []
            });

            bindProfessorInteractions(element, isBox);
        } else if (boundElements.has(element)) {
            // This element showed a professor before and no longer does, so undo the rating.
            for (const property of ["boxShadow", "borderLeft", "backgroundColor", "paddingLeft", "paddingTop", "paddingBottom", "borderRadius", "color", "cursor"]) {
                element.style[property] = "";
            }
            delete element.dataset.rtupUrl;
            delete element.dataset.rtupPayload;
            delete element.dataset.rtupName;
        }
    }
}
