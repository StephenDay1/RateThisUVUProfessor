// Utah Valley University: Schedule Planner (College Scheduler).
// See "Adding a university" in README.md for what each field does.

const university = {
    id: "uvu",
    rmpSchoolId: 18458,

    banner: {
        parentSelector: ".navbar",
        position: "bottom",
        background: "rgb(62, 138, 73)",
        color: "#000"
    },

    noRatingHint: "Click name to search manually.",

    findInstructors() {
        const path = window.location.pathname;
        if (path.includes("courses/")) {
            return uvuCourseInstructors();
        }
        if (path.includes("schedules/") || path.includes("currentschedule") || path.includes("cart")) {
            return uvuScheduleInstructors();
        }
        return [];
    }
};

function uvuInstructor(element) {
    return { element, name: element.textContent.trim() };
}

function uvuCourseInstructors() {
    const instructors = [];
    for (const row of document.querySelectorAll("tr")) {
        // Instructor and meeting-place both use hideOnMobileCss; instructor is always first.
        const cell = row.querySelector(":scope > .css-1p12g40-cellCss-hideOnMobileCss");
        if (cell) {
            instructors.push(uvuInstructor(cell));
        }
    }
    return instructors;
}

function uvuScheduleInstructors() {
    const cells = document.querySelectorAll(".css-14x2cgx-tabletDescrCss-descrCss > :nth-child(2)");
    return Array.from(cells, uvuInstructor);
}
