// Salt Lake Community College: student registration (Ellucian Banner 9).
// See "Adding a university" in README.md for what each field does.

// Each instructor is a link like:
//   <a class="email">Last, First <span class="faculty-primary-indicator">(Primary)</span></a>
const SLCC_INSTRUCTOR_LINKS = [
    'td[data-property="instructor"] a.email',       // Search results, plans, and blocks
    ".footable-row-detail a.email",                 // The same column, moved below its row on narrow screens
    ".listViewInstructorInformation a.email"        // Schedule Details
].join(", ");

const university = {
    id: "slcc",
    rmpSchoolId: 2765,

    banner: {
        parentSelector: "body",
        // Banner's Submit button sits at the bottom of the page, so stay clear of it.
        position: "top",
        background: "#1f4e8c",
        color: "#fff"
    },

    noRatingHint: "Click beside the name to search manually.",

    // Clicking a name opens Banner's own contact card, so ratings go on the box around it.
    findInstructors() {
        return Array.from(document.querySelectorAll(SLCC_INSTRUCTOR_LINKS), (link) => ({
            element: slccInstructorBox(link),
            name: slccInstructorName(link),
            isBox: true
        }));
    }
};

function slccInstructorBox(link) {
    // Usually the whole table cell.
    const cell = link.closest('td[data-property="instructor"]');
    if (cell && cell.querySelectorAll("a.email").length === 1) {
        return cell;
    }

    // Co-taught classes, and places without a cell, get a box around each name.
    const existing = link.closest(".rtup-name-box");
    if (existing) {
        return existing;
    }
    const box = document.createElement("span");
    box.className = "rtup-name-box";
    link.replaceWith(box);
    box.append(link);
    return box;
}

function slccInstructorName(link) {
    const copy = link.cloneNode(true);
    copy.querySelectorAll(".faculty-primary-indicator").forEach((label) => label.remove());
    return copy.textContent.trim();
}
