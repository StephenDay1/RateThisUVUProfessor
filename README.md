# Rate This University Professor
A simple Chrome and Firefox extension that adds Rate My Professors scores to your university's class registration!

| University | Where it works |
|---|---|
| Utah Valley University (UVU) | Schedule Planner |
| Salt Lake Community College (SLCC) | Student registration |

## Easily view scores and other information from [Rate My Professors](https://www.ratemyprofessors.com/) within your registration page

![Image](./src/images/ClassList-1.1-1280x800.png)

## Easily pick out your schedule for next semester

![Image](./src/images/ChooseASection-1.1-1280x800.png)

## We aren't able to find every professor automatically
If we can't find it, you're still only one click away from searching for them yourself on the Rate My Professors page.

![Image](./src/images/NoRatingFound.png)

![Image](./src/images/RateMyProfessorsResultsNoRatingFound.png)

## Adding a university
Each university has its own folder in `src/universities/`. Everything else is shared.

1. Create `src/universities/<id>/<id>.js` that defines a `university` object:
   - `id`: a short unique name. It keeps cached ratings separate between universities.
   - `rmpSchoolId`: the number in the school's Rate My Professors URL (`ratemyprofessors.com/school/<number>`).
   - `banner`: the promotion banner's `parentSelector`, `position` (`"top"` or `"bottom"`), `background` and `color`.
   - `noRatingHint`: the popup text that tells students where to click to search for a professor with no rating.
   - `findInstructors()`: returns `{ element, name }` for each instructor on the page. It runs again whenever the page changes. Names can be "Last, First" or "First Last". If names are already links, return the box around the name as `element` and add `isBox: true`, so the page's own links keep working.
2. Add the university to `src/universities/universities.js`.
3. Add its site to `optional_host_permissions` in `src/manifest.json`. Don't add it to `host_permissions` or `content_scripts`: a new required site makes Chrome disable the extension for current users until they approve it.
4. Add the university to the table above and the manifest's description.

Students turn on their own university from the extension's popup, which also opens after a first install.

## Releasing
1. Update `version` in `src/manifest.json`, then commit and push.
2. Run `./release.sh <version>`. It tags the commit, and GitHub Actions attaches the zip to a new release.
3. Upload that zip to the Chrome Web Store and Firefox Add-ons.

### Author

Stephen Day