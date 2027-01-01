// Every supported university, shared by the background scripts and the popup.
// Each origin must also be in optional_host_permissions in the manifest.
// See "Adding a university" in README.md.

const UNIVERSITIES = [
    {
        id: "uvu",
        name: "Utah Valley University",
        origins: ["https://uvu.collegescheduler.com/*"],
        matches: ["https://uvu.collegescheduler.com/*"]
    },
    {
        id: "slcc",
        name: "Salt Lake Community College",
        origins: ["https://lbforms.slcc.edu/*"],
        matches: ["https://lbforms.slcc.edu/StudentRegistrationSsb/*"]
    }
];
